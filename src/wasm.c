/*
 * txiki.js
 *
 * Copyright (c) 2019-present Saúl Ibarra Corretgé <s@saghul.net>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
 * THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

#include "mem.h"
#include "private.h"
#include "tjs.h"
#include "utils.h"

#include <inttypes.h>
#include <string.h>
#include <wasm_export.h>
#ifndef _WIN32
#include <sys/mman.h>
#endif

/* Internal WAMR headers for direct access to import/instance structures */
#include "wasm.h"
#include "wasm_memory.h"
#include "wasm_native.h"
#include "wasm_runtime.h"

/* WAMR has no header for it. */
uint32 get_libc_wasi_export_apis(NativeSymbol **p_libc_wasi_apis);

/* Every nested call between JS and a module has arrays of these sizes on the stack, whose limit is
 * 1 MB. More arguments or results are allocated. */
#define TJS__WASM_STACK_ARGS     16
#define TJS__WASM_STACK_RESULTS  4
#define TJS__WASM_ERROR_BUF_SIZE 256
/* From how many dropped externrefs on the first tjs__wasm_sweep_externrefs is worth it. Compile with 1
 * to look for references that it gives up too early: then nearly every call of an import sweeps. */
#ifndef TJS__WASM_SWEEP_SIZE
#define TJS__WASM_SWEEP_SIZE 256
#endif

typedef struct TJSWasmModule TJSWasmModule;
typedef struct TJSWasmInstance TJSWasmInstance;
typedef struct TJSWasmMemory TJSWasmMemory;

/* A JS value that WASM code can refer to. */
typedef struct {
    JSValue value;
    /* How many globals, table elements and C functions have it. Each of them owns a
     * reference to the value, so the instance, table or Global that it is in has to mark it. */
    uint32_t count;
    uint32_t next;
    /* Whether it is in dropped_externref of TJSWasmState, which has one more reference */
    bool is_dropped;
    /* Whether tjs__wasm_sweep_externrefs has found it in running code. Otherwise false */
    bool is_in_use;
} TJSWasmExternref;

/* What the instances of a runtime share. Finalizers use it, so it is only freed
 * after the JS engine, and not allocated by that. */
typedef struct TJSWasmState {
    /* The instances, sorted by func_ref_base */
    TJSWasmInstance **instances;
    uint32_t instance_count;
    uint32_t instance_capacity;
    /* A JS exception on its way through WASM code, which can go through several
     * instances. There is at most one: no JS runs before it gets back to JS. */
    bool has_pending_exception;
    JSValue pending_exception;
    /* How many calls from JS to WASM code are running, and the memories that they
     * may have grown: those of all instances that they went through. The list has
     * a reference to each. */
    uint32_t call_depth;
    TJSWasmMemory *entered_memories;
    /* The JS values that WASM code can refer to. A reference is the index of one, which
     * is never 0. The lists end with 0, and have those that are free, and those that
     * running WASM code can still refer to, although nothing that is counted has them: an
     * imported function has returned them, or a global or a table element that had one of
     * them has been overwritten. */
    TJSWasmExternref *externrefs;
    uint32_t externref_count;
    uint32_t externref_capacity;
    uint32_t free_externref;
    uint32_t dropped_externref;
    /* How many are in the latter, and from how many on tjs__wasm_sweep_externrefs is worth it */
    uint32_t dropped_externref_count;
    uint32_t dropped_externref_limit;
    /* The same for functions: their instances. The list has a reference to each. It is not
     * swept, because however many functions an instance has, it is in there only once. */
    TJSWasmInstance *dropped_instances;
    /* The last instance that a reference was looked up for, or NULL. Neighbours in a table
     * mostly have the same one. */
    TJSWasmInstance *recent_instance;
    /* The options of the WASI object whose proc_exit() is on its way back to JS, or else
     * JS_UNDEFINED, and what it was called with */
    JSValue wasi_exit_options;
    uint32_t wasi_exit_code;
} TJSWasmState;

static TJSWasmState *tjs__wasm_state(JSContext *ctx) {
    return TJS_GetRuntime(ctx)->wasm_ctx.state;
}

static TJSWasmState *tjs__wasm_state_rt(JSRuntime *rt) {
    TJSRuntime *qrt = JS_GetRuntimeOpaque(rt);
    return qrt->wasm_ctx.state;
}

/* NULL for a null reference: NULL_REF, or 0 in the arguments and results of a call. */
static TJSWasmExternref *tjs__externref_get(const TJSWasmState *state, uint32_t ref) {
    return ref > 0 && ref < state->externref_count ? &state->externrefs[ref] : NULL;
}

static JSValue tjs__externref_value(JSContext *ctx, uint32_t ref) {
    const TJSWasmExternref *r = tjs__externref_get(tjs__wasm_state(ctx), ref);
    return r ? JS_DupValue(ctx, r->value) : JS_NULL;
}

/* Get a reference to a JS value. The caller has it until it calls tjs__externref_unhold. */
static bool tjs__externref_hold(JSContext *ctx, JSValue val, uint32_t *p_ref) {
    if (JS_IsNull(val)) {
        *p_ref = NULL_REF;
        return true;
    }

    TJSWasmState *state = tjs__wasm_state(ctx);
    uint32_t ref = state->free_externref;
    if (ref > 0) {
        state->free_externref = state->externrefs[ref].next;
    } else {
        if (state->externref_count == state->externref_capacity) {
            uint32_t capacity = state->externref_capacity ? state->externref_capacity * 2 : 16;
            TJSWasmExternref *externrefs = tjs__realloc(state->externrefs, sizeof(*externrefs) * capacity);
            if (!externrefs) {
                JS_ThrowOutOfMemory(ctx);
                return false;
            }
            state->externrefs = externrefs;
            state->externref_capacity = capacity;
            if (state->externref_count == 0) {
                state->externref_count = 1;
            }
        }
        ref = state->externref_count++;
    }

    state->externrefs[ref] = (TJSWasmExternref){ .value = JS_DupValue(ctx, val), .count = 1 };
    *p_ref = ref;
    return true;
}

static void tjs__externref_mark(JSRuntime *rt, const TJSWasmState *state, uint32_t ref, JS_MarkFunc *mark_func) {
    const TJSWasmExternref *r = tjs__externref_get(state, ref);
    if (r) {
        JS_MarkValue(rt, r->value, mark_func);
    }
}

static void tjs__externref_recycle(TJSWasmState *state, uint32_t ref) {
    state->externrefs[ref] = (TJSWasmExternref){ .value = JS_NULL, .next = state->free_externref };
    state->free_externref = ref;
}

/* Give it up. WASM code that is still running can't have it in a local variable: it was
 * already waiting for JS when the reference was made. */
static void tjs__externref_unhold(JSContext *ctx, uint32_t ref) {
    TJSWasmState *state = tjs__wasm_state(ctx);
    TJSWasmExternref *r = tjs__externref_get(state, ref);
    if (r) {
        JSValue value = r->value;
        /* A call can have overwritten it in a global or a table: then it is in the list. */
        if (--r->count == 0 && !r->is_dropped) {
            tjs__externref_recycle(state, ref);
        }
        JS_FreeValue(ctx, value);
    }
}

/* A global or a table element has the reference from now on. */
static void tjs__externref_retain(JSRuntime *rt, TJSWasmState *state, uint32_t ref) {
    TJSWasmExternref *r = tjs__externref_get(state, ref);
    if (r) {
        r->count++;
        JS_DupValueRT(rt, r->value);
    }
}

/* It no longer has it. `is_finalizer` if it goes away with its instance, table or Global. That
 * can't wait for running code: the garbage collector may already have decided to free the value.
 * It doesn't have to, as what the code can get at is kept alive, unless it is overwritten. */
static void tjs__externref_release(JSRuntime *rt, TJSWasmState *state, uint32_t ref, bool is_finalizer) {
    TJSWasmExternref *r = tjs__externref_get(state, ref);
    if (!r) {
        return;
    }

    CHECK(r->count > 0);
    r->count--;
    if (state->call_depth > 0 && !is_finalizer && !r->is_dropped) {
        /* It can be in a local variable of WASM code. That something else has it as well
         * doesn't help: the running code may not keep that alive. */
        r->is_dropped = true;
        r->next = state->dropped_externref;
        state->dropped_externref = ref;
        state->dropped_externref_count++;
        return;
    }
    JSValue value = r->value;
    if (r->count == 0 && !r->is_dropped) {
        tjs__externref_recycle(state, ref);
    }
    JS_FreeValueRT(rt, value);
}

/* Give up those in dropped_externref that running code can't have: all, unless
 * tjs__wasm_sweep_externrefs has found some. */
static void tjs__wasm_free_dropped_externrefs(JSRuntime *rt, TJSWasmState *state) {
    uint32_t ref = state->dropped_externref;
    state->dropped_externref = 0;
    state->dropped_externref_count = 0;
    while (ref) {
        TJSWasmExternref *r = &state->externrefs[ref];
        uint32_t next = r->next;
        if (r->is_in_use) {
            r->is_in_use = false;
            r->next = state->dropped_externref;
            state->dropped_externref = ref;
            state->dropped_externref_count++;
        } else {
            JSValue value = r->value;
            r->is_dropped = false;
            if (r->count == 0) {
                tjs__externref_recycle(state, ref);
            }
            JS_FreeValueRT(rt, value);
        }
        ref = next;
    }
    state->dropped_externref_limit = state->dropped_externref_count * 2 + TJS__WASM_SWEEP_SIZE;
}

static void tjs__funcref_mark(JSRuntime *rt, TJSWasmState *state, uint32_t ref, JS_MarkFunc *mark_func);
static void tjs__funcref_retain(JSRuntime *rt, TJSWasmState *state, uint32_t ref);
static void tjs__funcref_release(JSRuntime *rt, TJSWasmState *state, uint32_t ref, bool is_finalizer);

static void tjs__wasm_mark_ref(JSRuntime *rt, uint8_t type, uint32_t ref, JS_MarkFunc *mark_func) {
    TJSWasmState *state = tjs__wasm_state_rt(rt);
    if (type == VALUE_TYPE_EXTERNREF) {
        tjs__externref_mark(rt, state, ref, mark_func);
    } else {
        tjs__funcref_mark(rt, state, ref, mark_func);
    }
}

static void tjs__wasm_retain_ref(JSRuntime *rt, uint8_t type, uint32_t ref) {
    TJSWasmState *state = tjs__wasm_state_rt(rt);
    if (type == VALUE_TYPE_EXTERNREF) {
        tjs__externref_retain(rt, state, ref);
    } else {
        tjs__funcref_retain(rt, state, ref);
    }
}

static void tjs__wasm_release_ref(JSRuntime *rt, uint8_t type, uint32_t ref, bool is_finalizer) {
    TJSWasmState *state = tjs__wasm_state_rt(rt);
    if (type == VALUE_TYPE_EXTERNREF) {
        tjs__externref_release(rt, state, ref, is_finalizer);
    } else {
        tjs__funcref_release(rt, state, ref, is_finalizer);
    }
}

static bool tjs__wasm_is_ref_type(uint8_t type) {
    return type == VALUE_TYPE_EXTERNREF || type == VALUE_TYPE_FUNCREF;
}

struct TJSWasmModule {
    wasm_module_t module;
    /* What it was made from, in the memory of a SharedArrayBuffer: the copies of the module
     * use the same, also those in other threads. So nothing may change it. */
    struct {
        uint8_t *bytes;
        size_t size;
    } data;
    /* Held by the JS Module object and by each native instance. WAMR needs the
     * module to outlive its instances, and a JS-level reference can't ensure
     * that: when Module and Instance die in the same GC cycle, finalizers run
     * in arbitrary order. */
    uint32_t ref_count;
};

static void tjs__wasm_module_unref(JSRuntime *rt, TJSWasmModule *m) {
    CHECK(m->ref_count > 0);
    if (--m->ref_count > 0) {
        return;
    }
    if (m->module) {
        wasm_runtime_unload(m->module);
    }
    tjs__sab_free(NULL, m->data.bytes);
    js_free_rt(rt, m);
}

static void tjs_wasm_module_finalizer(JSRuntime *rt, JSValue val) {
    TJSWasmModule *m = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_MODULE));
    if (m) {
        tjs__wasm_module_unref(rt, m);
    }
}

static JSClassDef tjs_wasm_module_class = {
    "Module",
    .finalizer = tjs_wasm_module_finalizer,
};

/* Linear memory. We allocate it instead of WAMR, so that several instances can
 * use the same one. */
struct TJSWasmMemory {
    /* Held by the native Memory object, by each instance that uses the memory,
     * by the current ArrayBuffer and by TJSWasmState. JS references can't ensure
     * that it outlives them: finalizers of a GC cycle run in arbitrary order. */
    uint32_t ref_count;
    WASMMemoryInstance inst;
    bool has_maximum;
    uint32_t maximum;
    /* The current ArrayBuffer (memory.buffer), or JS_UNDEFINED. The reference
     * belongs to the native Memory object, which marks and frees it. Detached
     * and replaced whenever the memory grows. */
    JSValue buffer;
    size_t buffer_size;
    /* Whether it is in the list of TJSWasmState, and what comes after it there */
    bool is_entered;
    TJSWasmMemory *next_entered;
};

/* A memory never moves: native requests that read or write it have its address, and
 * memory.grow can't wait for them. So the addresses for all pages that it can ever have
 * are reserved from the start, which costs nothing, and growing makes more of them usable. */
static uint8_t *tjs__wasm_reserve(size_t size) {
#ifdef _WIN32
    return VirtualAlloc(NULL, size, MEM_RESERVE, PAGE_NOACCESS);
#else
    void *data = mmap(NULL, size, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    return data == MAP_FAILED ? NULL : data;
#endif
}

static void tjs__wasm_unreserve(uint8_t *data, size_t size) {
#ifdef _WIN32
    CHECK(VirtualFree(data, 0, MEM_RELEASE));
#else
    /* Linux merges adjacent mappings. Unmapping the middle of one splits it, which fails if the
     * process has as many mappings as it may have (vm.max_map_count). Then only free the RAM. */
    if (munmap(data, size) != 0) {
        madvise(data, size, MADV_DONTNEED);
    }
#endif
}

/* Fails if that leaves too few addresses for everything else: without any for its stack, a
 * thread can't start, which aborts the process. */
static uint8_t *tjs__wasm_reserve_growable(size_t size) {
    const size_t spare_size = 128 * 1024 * 1024;
    uint8_t *data = tjs__wasm_reserve(size);
    if (!data) {
        return NULL;
    }
    uint8_t *spare = tjs__wasm_reserve(spare_size);
    if (!spare) {
        tjs__wasm_unreserve(data, size);
        return NULL;
    }
    tjs__wasm_unreserve(spare, spare_size);
    return data;
}

static bool tjs__wasm_memory_try_init(WASMMemoryInstance *inst, uint32_t initial, uint32_t maximum) {
    const size_t page = DEFAULT_NUM_BYTES_PER_PAGE;
    const size_t size = maximum * page;
    uint8_t *data = NULL;

    if (maximum > 0) {
        data = maximum > initial ? tjs__wasm_reserve_growable(size) : tjs__wasm_reserve(size);
        if (!data) {
            return false;
        }
    }

    inst->module_type = Wasm_Module_Bytecode;
    inst->is_host_memory = 1;
    inst->num_bytes_per_page = page;
    inst->max_page_count = maximum;
    inst->memory_data = data;
    inst->memory_data_end = data;
    inst->heap_data = data;
    inst->heap_data_end = data;
#ifdef MADV_HUGEPAGE
    /* Random reads of a big memory are a quarter faster with huge pages. */
    if (initial * page >= 2 * 1024 * 1024) {
        madvise(data, size, MADV_HUGEPAGE);
    }
#endif
    if (!wasm_memory_enlarge(inst, initial)) {
        tjs__wasm_unreserve(data, size);
        return false;
    }
    return true;
}

static bool tjs__wasm_memory_init(JSContext *ctx, WASMMemoryInstance *inst, uint32_t initial, uint32_t maximum) {
    bool collected = false;

    while (!tjs__wasm_memory_try_init(inst, initial, maximum)) {
        if (!collected) {
            /* Instances that nobody uses any more keep their memories until the GC runs, which
             * doesn't know how many addresses that would free. */
            JS_RunGC(JS_GetRuntime(ctx));
            collected = true;
        } else if (maximum > initial) {
            /* There is only room for fewer pages, for example because of `ulimit -v`. */
            maximum = initial + (maximum - initial) / 2;
        } else {
            return false;
        }
    }
    return true;
}

static void tjs__wasm_memory_unref(JSRuntime *rt, void *opaque) {
    TJSWasmMemory *mem = opaque;
    CHECK(mem->ref_count > 0);
    if (--mem->ref_count > 0) {
        return;
    }
    if (mem->inst.memory_data) {
        tjs__wasm_unreserve(mem->inst.memory_data, (size_t) mem->inst.max_page_count * DEFAULT_NUM_BYTES_PER_PAGE);
    }
    js_free_rt(rt, mem);
}

static void tjs_wasm_memory_finalizer(JSRuntime *rt, JSValue val) {
    TJSWasmMemory *mem = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_MEMORY));
    if (mem) {
        JSValue buffer = mem->buffer;
        mem->buffer = JS_UNDEFINED;
        JS_FreeValueRT(rt, buffer);
        tjs__wasm_memory_unref(rt, mem);
    }
}

static void tjs_wasm_memory_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWasmMemory *mem = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_MEMORY));
    if (mem) {
        JS_MarkValue(rt, mem->buffer, mark_func);
    }
}

static JSClassDef tjs_wasm_memory_class = {
    "Memory",
    .finalizer = tjs_wasm_memory_finalizer,
    .gc_mark = tjs_wasm_memory_mark,
};

/* A table. We allocate it instead of WAMR, so that several instances can use the
 * same one, and so that it can grow. */
typedef struct {
    JSContext *ctx;
    /* Moves when the table grows. */
    WASMTableInstance *inst;
    uint32_t capacity;
    bool has_maximum;
} TJSWasmTable;

/* What is allocated for the elements. WAMR only knows the second part. */
typedef struct {
    TJSWasmTable *table;
    WASMTableInstance inst;
} TJSWasmTableStorage;

static TJSWasmTableStorage *tjs__wasm_table_storage(WASMTableInstance *inst) {
    return (TJSWasmTableStorage *) ((uint8_t *) inst - offsetof(TJSWasmTableStorage, inst));
}

/* The elements are about to be overwritten. */
static void tjs__wasm_release_elems(WASMTableInstance *inst, uint32 start, uint32 count) {
    JSRuntime *rt = JS_GetRuntime(tjs__wasm_table_storage(inst)->table->ctx);
    for (uint32_t j = 0; j < count; j++) {
        tjs__wasm_release_ref(rt, inst->elem_type, inst->elems[start + j], false);
    }
}

/* They have been written. */
static void tjs__wasm_retain_elems(WASMTableInstance *inst, uint32 start, uint32 count) {
    JSRuntime *rt = JS_GetRuntime(tjs__wasm_table_storage(inst)->table->ctx);
    for (uint32_t j = 0; j < count; j++) {
        tjs__wasm_retain_ref(rt, inst->elem_type, inst->elems[start + j]);
    }
}

static void tjs_wasm_table_finalizer(JSRuntime *rt, JSValue val) {
    TJSWasmTable *t = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_TABLE));
    if (t) {
        if (t->inst) {
            for (uint32_t j = 0; j < t->inst->cur_size; j++) {
                tjs__wasm_release_ref(rt, t->inst->elem_type, t->inst->elems[j], true);
            }
            tjs__free(tjs__wasm_table_storage(t->inst));
        }
        js_free_rt(rt, t);
    }
}

static void tjs_wasm_table_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWasmTable *t = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_TABLE));
    if (t && t->inst) {
        for (uint32_t j = 0; j < t->inst->cur_size; j++) {
            /* Most elements of a big table can be null. */
            if (t->inst->elems[j] != NULL_REF) {
                tjs__wasm_mark_ref(rt, t->inst->elem_type, t->inst->elems[j], mark_func);
            }
        }
    }
}

static JSClassDef tjs_wasm_table_class = {
    "Table",
    .finalizer = tjs_wasm_table_finalizer,
    .gc_mark = tjs_wasm_table_mark,
};

/* A function as other instances call it: the way in which WAMR imports a function
 * of another module. */
typedef struct {
    WASMFunctionInstance func;
    WASMFunctionImport import;
} TJSWasmImportedFunc;

struct TJSWasmInstance {
    TJSWasmModule *module;
    wasm_module_inst_t module_inst;
    wasm_exec_env_t exec_env;
    /* The native Instance itself, without a reference */
    JSValue obj;
    /* The reference to function n is func_ref_base + n. The ranges of the instances
     * of a runtime don't overlap, so a reference means the same in all of them.
     * NULL_REF is in none, and neither is 0, so that a reference which nobody has
     * set isn't mistaken for a function. 0 also stands for not having a range. */
    uint32_t func_ref_base;
    uint32_t func_count;
    /* By function, allocated when needed */
    TJSWasmImportedFunc **imported_funcs;
    /* What JS sees as each function, or JS_UNDEFINED: always the same object */
    JSValue *func_wrappers;
    /* The native Tables, by WAMR's index: the imported ones come first */
    JSValue *tables;
    uint32_t table_count;
    JSContext *ctx;
    /* By position among the imported functions: the JS function, or JS_UNDEFINED for
     * one of WASI, and how WAMR calls it. WAMR keeps the latter in the module, but each
     * instance can get something else for the same import. */
    JSValue *import_funcs;
    WASMFunctionImport *func_imports;
    uint32_t import_func_count;
    /* Native Globals whose storage this instance uses, indexed like WAMR's
     * import_globals (JS_UNDEFINED where it has a copy of the value). */
    JSValue *import_globals;
    uint32_t import_global_count;
    /* The memory that the module imports or defines, of which there is at most
     * one: JS_UNDEFINED and NULL without. The native Memory object keeps the
     * current ArrayBuffer reachable, which this instance has to detach when it
     * grows the memory. */
    JSValue memory_obj;
    TJSWasmMemory *memory;
    /* The options of its WASI object, or JS_UNDEFINED */
    JSValue wasi_options;
    /* Whether proc_exit() only ends the call, and not the process or worker */
    bool returns_on_exit;
    /* Whether it is in dropped_instances of TJSWasmState, and what comes after it there */
    bool is_dropped;
    TJSWasmInstance *next_dropped;
};

/* How many instances have a range that starts at `ref` or before it. */
static uint32_t tjs__wasm_count_instances_to(const TJSWasmState *state, uint32_t ref) {
    uint32_t low = 0, high = state->instance_count;
    while (low < high) {
        uint32_t middle = low + (high - low) / 2;
        if (state->instances[middle]->func_ref_base <= ref) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

/* The instance whose function a reference stands for, or NULL. */
static TJSWasmInstance *tjs__wasm_find_instance(TJSWasmState *state, uint32_t ref) {
    TJSWasmInstance *i = state->recent_instance;
    if (i && ref - i->func_ref_base < i->func_count) {
        return i;
    }
    uint32_t end = ref == NULL_REF ? 0 : tjs__wasm_count_instances_to(state, ref);
    if (end == 0) {
        return NULL;
    }
    i = state->instances[end - 1];
    if (ref - i->func_ref_base >= i->func_count) {
        return NULL;
    }
    state->recent_instance = i;
    return i;
}

static void tjs__funcref_mark(JSRuntime *rt, TJSWasmState *state, uint32_t ref, JS_MarkFunc *mark_func) {
    const TJSWasmInstance *i = tjs__wasm_find_instance(state, ref);
    if (i) {
        JS_MarkValue(rt, i->obj, mark_func);
    }
}

/* A global or a table element has the function from now on, and owns a reference to its
 * instance. */
static void tjs__funcref_retain(JSRuntime *rt, TJSWasmState *state, uint32_t ref) {
    if (ref != NULL_REF) {
        const TJSWasmInstance *i = tjs__wasm_find_instance(state, ref);
        CHECK_NOT_NULL(i);
        JS_DupValueRT(rt, i->obj);
    }
}

/* It no longer has it. As for tjs__externref_release. */
static void tjs__funcref_release(JSRuntime *rt, TJSWasmState *state, uint32_t ref, bool is_finalizer) {
    /* None for a null reference, or if the same GC cycle has already freed the instance. */
    TJSWasmInstance *i = tjs__wasm_find_instance(state, ref);
    if (!i) {
        CHECK(is_finalizer || ref == NULL_REF);
        return;
    }
    if (state->call_depth > 0 && !is_finalizer && !i->is_dropped) {
        i->is_dropped = true;
        i->next_dropped = state->dropped_instances;
        state->dropped_instances = i;
        return;
    }
    JS_FreeValueRT(rt, i->obj);
}

/* No WASM code is running. */
static void tjs__wasm_free_dropped_instances(JSRuntime *rt, TJSWasmState *state) {
    while (state->dropped_instances) {
        TJSWasmInstance *i = state->dropped_instances;
        state->dropped_instances = i->next_dropped;
        i->is_dropped = false;
        JS_FreeValueRT(rt, i->obj);
    }
}

static void tjs__wasm_unregister_instance(TJSWasmState *state, TJSWasmInstance *i) {
    if (state->recent_instance == i) {
        state->recent_instance = NULL;
    }
    uint32_t end = tjs__wasm_count_instances_to(state, i->func_ref_base);
    CHECK(end > 0 && state->instances[end - 1] == i);
    memmove(&state->instances[end - 1], &state->instances[end], sizeof(i) * (state->instance_count - end));
    state->instance_count--;
}

/* The next global of a reference type that the instance owns, from `*p_idx` on, or NULL. */
static const uint32_t *tjs__wasm_next_ref_global(const TJSWasmInstance *i, uint32_t *p_idx, uint8_t *p_type) {
    const WASMModuleInstance *module_inst = (const WASMModuleInstance *) i->module_inst;
    while (module_inst && *p_idx < module_inst->e->global_count) {
        const WASMGlobalInstance *global = &module_inst->e->globals[(*p_idx)++];
        if (tjs__wasm_is_ref_type(global->type) && !global->import_global_inst) {
            *p_type = global->type;
            return (const uint32_t *) (module_inst->global_data + global->data_offset);
        }
    }
    return NULL;
}

static void tjs__wasm_store_ref(JSRuntime *rt, uint8_t type, uint32_t *global_addr, uint32_t ref) {
    uint32_t previous = *global_addr;
    tjs__wasm_retain_ref(rt, type, ref);
    *global_addr = ref;
    tjs__wasm_release_ref(rt, type, previous, false);
}

/* global.set for a global of a reference type. */
static void tjs__wasm_set_ref_global(WASMModuleInstance *module_inst, uint8 type, uint32 *global_addr, uint32 ref) {
    TJSWasmInstance *i = wasm_runtime_get_custom_data((wasm_module_inst_t) module_inst);
    CHECK_NOT_NULL(i);
    tjs__wasm_store_ref(JS_GetRuntime(i->ctx), type, global_addr, ref);
}

static void tjs_wasm_instance_finalizer(JSRuntime *rt, JSValue val) {
    TJSWasmInstance *i = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_INSTANCE));
    if (i) {
        if (i->func_ref_base) {
            tjs__wasm_unregister_instance(tjs__wasm_state_rt(rt), i);
        }
        const uint32_t *ref;
        uint8_t type;
        for (uint32_t j = 0; (ref = tjs__wasm_next_ref_global(i, &j, &type));) {
            tjs__wasm_release_ref(rt, type, *ref, true);
        }
        if (i->exec_env) {
            wasm_runtime_destroy_exec_env(i->exec_env);
        }
        if (i->module_inst) {
            wasm_runtime_deinstantiate(i->module_inst);
        }
        /* WAMR looks at the memory once more when it deinstantiates. */
        JS_FreeValueRT(rt, i->memory_obj);
        JS_FreeValueRT(rt, i->wasi_options);
        if (i->memory) {
            tjs__wasm_memory_unref(rt, i->memory);
        }
        for (uint32_t j = 0; j < i->import_func_count; j++) {
            JS_FreeValueRT(rt, i->import_funcs[j]);
        }
        js_free_rt(rt, i->import_funcs);
        js_free_rt(rt, i->func_imports);
        for (uint32_t j = 0; j < i->import_global_count; j++) {
            JS_FreeValueRT(rt, i->import_globals[j]);
        }
        js_free_rt(rt, i->import_globals);
        for (uint32_t j = 0; j < i->table_count; j++) {
            JS_FreeValueRT(rt, i->tables[j]);
        }
        js_free_rt(rt, i->tables);
        for (uint32_t j = 0; i->imported_funcs && j < i->func_count; j++) {
            js_free_rt(rt, i->imported_funcs[j]);
        }
        js_free_rt(rt, i->imported_funcs);
        for (uint32_t j = 0; i->func_wrappers && j < i->func_count; j++) {
            JS_FreeValueRT(rt, i->func_wrappers[j]);
        }
        js_free_rt(rt, i->func_wrappers);
        if (i->module) {
            tjs__wasm_module_unref(rt, i->module);
        }
        js_free_rt(rt, i);
    }
}

static void tjs_wasm_instance_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWasmInstance *i = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_INSTANCE));
    if (i) {
        for (uint32_t j = 0; j < i->import_func_count; j++) {
            JS_MarkValue(rt, i->import_funcs[j], mark_func);
        }
        for (uint32_t j = 0; j < i->import_global_count; j++) {
            JS_MarkValue(rt, i->import_globals[j], mark_func);
        }
        for (uint32_t j = 0; j < i->table_count; j++) {
            JS_MarkValue(rt, i->tables[j], mark_func);
        }
        for (uint32_t j = 0; i->func_wrappers && j < i->func_count; j++) {
            JS_MarkValue(rt, i->func_wrappers[j], mark_func);
        }
        const uint32_t *ref;
        uint8_t type;
        for (uint32_t j = 0; (ref = tjs__wasm_next_ref_global(i, &j, &type));) {
            tjs__wasm_mark_ref(rt, type, *ref, mark_func);
        }
        JS_MarkValue(rt, i->memory_obj, mark_func);
        JS_MarkValue(rt, i->wasi_options, mark_func);
    }
}

static JSClassDef tjs_wasm_instance_class = {
    "Instance",
    .finalizer = tjs_wasm_instance_finalizer,
    .gc_mark = tjs_wasm_instance_mark,
};

/* Storage of a Global that JS created. WAMR finds the value of an imported
 * global through the module instance and the global instance that define it, so
 * this stands in for both. WAMR only reads the global_data of the former and
 * the data_offset of the latter. */
typedef struct {
    WASMModuleInstance module_inst;
    WASMGlobalInstance global;
    WASMValue value;
} TJSWasmHostGlobal;

typedef struct {
    WASMModuleInstance *module_inst;
    WASMGlobalInstance *global;
    /* Owner of the two above: the Instance that exports the global, or `host`
     * for one that JS created. */
    JSValue instance;
    TJSWasmHostGlobal *host;
} TJSWasmGlobal;

/* The reference in the storage of a Global that JS created, or NULL. */
static const uint32_t *tjs__wasm_host_ref(const TJSWasmGlobal *g) {
    return g->host && tjs__wasm_is_ref_type(g->host->global.type) ? &g->host->value.ref_index : NULL;
}

static void tjs_wasm_global_finalizer(JSRuntime *rt, JSValue val) {
    TJSWasmGlobal *g = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_GLOBAL));
    if (g) {
        const uint32_t *ref = tjs__wasm_host_ref(g);
        if (ref) {
            tjs__wasm_release_ref(rt, g->host->global.type, *ref, true);
        }
        JS_FreeValueRT(rt, g->instance);
        js_free_rt(rt, g->host);
        js_free_rt(rt, g);
    }
}

static void tjs_wasm_global_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSWasmGlobal *g = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_WASM_GLOBAL));
    if (g) {
        const uint32_t *ref = tjs__wasm_host_ref(g);
        if (ref) {
            tjs__wasm_mark_ref(rt, g->host->global.type, *ref, mark_func);
        }
        JS_MarkValue(rt, g->instance, mark_func);
    }
}

static JSClassDef tjs_wasm_global_class = {
    "Global",
    .finalizer = tjs_wasm_global_finalizer,
    .gc_mark = tjs_wasm_global_mark,
};

static JSValue tjs_new_wasm_module(JSContext *ctx) {
    TJSWasmModule *m;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_MODULE));
    if (JS_IsException(obj)) {
        return obj;
    }

    m = js_mallocz(ctx, sizeof(*m));
    if (!m) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    m->ref_count = 1;
    JS_SetOpaque(obj, m);
    return obj;
}

static TJSWasmModule *tjs_wasm_module_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WASM_MODULE));
}

static JSValue tjs_new_wasm_instance(JSContext *ctx) {
    TJSWasmInstance *i;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_INSTANCE));
    if (JS_IsException(obj)) {
        return obj;
    }

    i = js_mallocz(ctx, sizeof(*i));
    if (!i) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    i->ctx = ctx;
    i->obj = obj;
    i->memory_obj = JS_UNDEFINED;
    i->wasi_options = JS_UNDEFINED;

    JS_SetOpaque(obj, i);
    return obj;
}

static TJSWasmInstance *tjs_wasm_instance_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WASM_INSTANCE));
}

static JSValue tjs_new_wasm_global(JSContext *ctx) {
    TJSWasmGlobal *g;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_GLOBAL));
    if (JS_IsException(obj)) {
        return obj;
    }

    g = js_mallocz(ctx, sizeof(*g));
    if (!g) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    g->instance = JS_UNDEFINED;

    JS_SetOpaque(obj, g);
    return obj;
}

static TJSWasmGlobal *tjs_wasm_global_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WASM_GLOBAL));
}

static uint8_t *tjs__wasm_global_data(const TJSWasmGlobal *g) {
    return g->module_inst->global_data + g->global->data_offset;
}

typedef struct {
    uint8_t type;
    wasm_valkind_t kind;
    const char *name;
} TJSWasmValueType;

static const TJSWasmValueType tjs__wasm_value_types[] = {
    { VALUE_TYPE_I32, WASM_I32, "i32" },
    { VALUE_TYPE_I64, WASM_I64, "i64" },
    { VALUE_TYPE_F32, WASM_F32, "f32" },
    { VALUE_TYPE_F64, WASM_F64, "f64" },
    { VALUE_TYPE_V128, WASM_V128, "v128" },
    { VALUE_TYPE_EXTERNREF, WASM_EXTERNREF, "externref" },
    { VALUE_TYPE_FUNCREF, WASM_FUNCREF, "funcref" },
};

static const TJSWasmValueType *tjs__wasm_value_type(uint8_t type) {
    for (size_t i = 0; i < countof(tjs__wasm_value_types); i++) {
        if (tjs__wasm_value_types[i].type == type) {
            return &tjs__wasm_value_types[i];
        }
    }
    /* WAMR doesn't load a module with any other type. */
    abort();
}

JSValue tjs_throw_wasm_error(JSContext *ctx, const char *name, const char *msg) {
    CHECK_NOT_NULL(msg);
    JSValue obj = JS_NewError(ctx);
    JS_DefinePropertyValueStr(ctx, obj, "message", JS_NewString(ctx, msg), JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
    JS_DefinePropertyValueStr(ctx, obj, "wasmError", JS_NewString(ctx, name), JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
    if (JS_IsException(obj)) {
        obj = JS_NULL;
    }
    return JS_Throw(ctx, obj);
}

static JSValue tjs__wasm_val_to_js(JSContext *ctx, const wasm_val_t *val) {
    switch (val->kind) {
        case WASM_I32:
            return JS_NewInt32(ctx, val->of.i32);
        case WASM_I64:
            return JS_NewBigInt64(ctx, val->of.i64);
        case WASM_F32:
            return JS_NewFloat64(ctx, (double) val->of.f32);
        case WASM_F64:
            return JS_NewFloat64(ctx, val->of.f64);
        default:
            return JS_UNDEFINED;
    }
}

static JSValue tjs_new_wasm_memory(JSContext *ctx, uint32_t initial, uint32_t maximum, bool has_maximum) {
    TJSWasmMemory *mem;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_MEMORY));
    if (JS_IsException(obj)) {
        return obj;
    }

    mem = js_mallocz(ctx, sizeof(*mem));
    if (!mem) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    if (!tjs__wasm_memory_init(ctx, &mem->inst, initial, maximum)) {
        js_free(ctx, mem);
        JS_FreeValue(ctx, obj);
        return JS_ThrowRangeError(ctx, "could not allocate the WebAssembly memory");
    }

    mem->ref_count = 1;
    mem->has_maximum = has_maximum;
    mem->maximum = maximum;
    mem->buffer = JS_UNDEFINED;

    JS_SetOpaque(obj, mem);
    return obj;
}

static TJSWasmMemory *tjs_wasm_memory_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WASM_MEMORY));
}

static TJSWasmTable *tjs_wasm_table_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_WASM_TABLE));
}

static size_t tjs__wasm_memory_size(const TJSWasmMemory *mem) {
    return (size_t) mem->inst.cur_page_count * mem->inst.num_bytes_per_page;
}

/* Whether the memory has grown since the current ArrayBuffer was created. */
static bool tjs__wasm_memory_changed(const TJSWasmMemory *mem) {
    return tjs__wasm_memory_size(mem) != mem->buffer_size;
}

/* Detach the current ArrayBuffer, if any. */
static void tjs__wasm_drop_memory_buffer(JSContext *ctx, TJSWasmMemory *mem) {
    JSValue buffer = mem->buffer;
    if (JS_IsUndefined(buffer)) {
        return;
    }
    mem->buffer = JS_UNDEFINED;
    /* Requests that use the memory only have the ArrayBuffer, which gives it up now. */
    if (tjs__buf_on_unpin(ctx, buffer, tjs__wasm_memory_unref, mem)) {
        mem->ref_count++;
    }
    JS_DetachArrayBuffer(ctx, buffer);
    JS_FreeValue(ctx, buffer);
}

/* Drop the ArrayBuffers that no longer match their memory. Has to be called each
 * time after wasm code ran, before any JS code does: a `memory.grow` instruction
 * can change the memory of any instance that the code went through. */
static void tjs__wasm_drop_changed_memory_buffers(JSContext *ctx) {
    for (TJSWasmMemory *mem = tjs__wasm_state(ctx)->entered_memories; mem; mem = mem->next_entered) {
        if (tjs__wasm_memory_changed(mem)) {
            tjs__wasm_drop_memory_buffer(ctx, mem);
        }
    }
}

/* WASM code of an instance with this memory, or NULL, is about to run. */
static void tjs__wasm_enter_memory(TJSWasmState *state, TJSWasmMemory *mem) {
    if (mem && !mem->is_entered) {
        mem->ref_count++;
        mem->is_entered = true;
        mem->next_entered = state->entered_memories;
        state->entered_memories = mem;
    }
}

/* Has to be called before WASM code of the instance runs. Its exec_env can be busy:
 * with a call that went on to another instance, and from there to JS. WAMR runs
 * all of that on the same exec_env, and takes the instance from it.
 * Returns what tjs__wasm_leave needs. */
static WASMModuleInstance *tjs__wasm_enter(JSContext *ctx, TJSWasmInstance *i) {
    TJSWasmState *state = tjs__wasm_state(ctx);
    WASMModuleInstance *previous = (WASMModuleInstance *) i->exec_env->module_inst;

    state->call_depth++;
    tjs__wasm_enter_memory(state, i->memory);
    wasm_host_enter_instance(i->exec_env, (WASMModuleInstance *) i->module_inst);
    return previous;
}

/* The opposite of incrementing call_depth. */
static void tjs__wasm_end_call(JSContext *ctx) {
    TJSWasmState *state = tjs__wasm_state(ctx);

    /* Until then an outer call can grow the memory again, and can have references in its
     * local variables. */
    if (--state->call_depth > 0) {
        return;
    }
    while (state->entered_memories) {
        TJSWasmMemory *mem = state->entered_memories;
        state->entered_memories = mem->next_entered;
        mem->is_entered = false;
        tjs__wasm_memory_unref(JS_GetRuntime(ctx), mem);
    }
    tjs__wasm_free_dropped_externrefs(JS_GetRuntime(ctx), state);
    tjs__wasm_free_dropped_instances(JS_GetRuntime(ctx), state);
}

/* Has to be called after it ran, before any JS code does, and after its results have
 * been converted. */
static void tjs__wasm_leave(JSContext *ctx, TJSWasmInstance *i, WASMModuleInstance *previous) {
    wasm_host_enter_instance(i->exec_env, previous);
    tjs__wasm_drop_changed_memory_buffers(ctx);
    tjs__wasm_end_call(ctx);
}

/* Throw what made a call of the instance fail: what an imported JS function threw,
 * or else WAMR's own exception. If that stands for proc_exit(), it has the exit code, and the
 * options that say which WASI object it was. */
static JSValue tjs__wasm_throw(JSContext *ctx, TJSWasmInstance *i, const char *fallback) {
    TJSWasmState *state = tjs__wasm_state(ctx);
    JSValue wasi_options = state->wasi_exit_options;
    uint32_t wasi_exit_code = state->wasi_exit_code;
    state->wasi_exit_options = JS_UNDEFINED;

    if (state->has_pending_exception) {
        state->has_pending_exception = false;
        wasm_runtime_clear_exception(i->module_inst);
        return JS_Throw(ctx, state->pending_exception);
    }

    /* In a worker that is being terminated, throw what no JS code can catch. */
    if (JS_PollInterrupts(ctx)) {
        JS_FreeValue(ctx, wasi_options);
        wasm_runtime_clear_exception(i->module_inst);
        return JS_EXCEPTION;
    }

    const char *exception = wasm_runtime_get_exception(i->module_inst);
    /* Use the exception string before clearing, since clear zeroes the buffer */
    tjs_throw_wasm_error(ctx, "RuntimeError", exception ? exception : fallback);
    if (!JS_IsUndefined(wasi_options)) {
        JSValue err = JS_GetException(ctx);
        JS_DefinePropertyValueStr(ctx,
                                  err,
                                  "wasiExitCode",
                                  JS_NewUint32(ctx, wasi_exit_code),
                                  JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
        JS_DefinePropertyValueStr(ctx, err, "wasiOptions", wasi_options, JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
        JS_Throw(ctx, err);
    }
    wasm_runtime_clear_exception(i->module_inst);
    return JS_EXCEPTION;
}

static bool tjs__js_to_wasm_val(JSContext *ctx, JSValue jsval, wasm_valkind_t type, wasm_val_t *val) {
    val->kind = type;
    switch (type) {
        case WASM_I32: {
            int32_t i32;
            if (JS_ToInt32(ctx, &i32, jsval)) {
                return false;
            }
            val->of.i32 = i32;
            return true;
        }
        case WASM_I64: {
            int64_t i64;
            if (JS_ToBigInt64(ctx, &i64, jsval)) {
                return false;
            }
            val->of.i64 = i64;
            return true;
        }
        case WASM_F32: {
            double f64;
            if (JS_ToFloat64(ctx, &f64, jsval)) {
                return false;
            }
            val->of.f32 = (float) f64;
            return true;
        }
        case WASM_F64: {
            double f64;
            if (JS_ToFloat64(ctx, &f64, jsval)) {
                return false;
            }
            val->of.f64 = f64;
            return true;
        }
        case WASM_EXTERNREF: {
            /* The caller has to release it with tjs__externref_unhold. */
            uint32_t ref;
            if (!tjs__externref_hold(ctx, jsval, &ref)) {
                return false;
            }
            val->of.foreign = ref == NULL_REF ? 0 : ref;
            return true;
        }
        default:
            JS_ThrowTypeError(ctx, "unsupported WebAssembly type");
            return false;
    }
}

static WASMFuncType *tjs__wasm_func_type(const WASMFunctionInstance *func) {
    return func->is_import_func ? func->u.func_import->func_type : func->u.func->func_type;
}

/* Whether the function takes or returns a value of this type. */
static bool tjs__wasm_has_type(const WASMFuncType *type, uint8_t value_type) {
    for (uint32_t j = 0; j < (uint32_t) type->param_count + type->result_count; j++) {
        if (type->types[j] == value_type) {
            return true;
        }
    }
    return false;
}

/* call_indirect has found a function of another instance. A failure traps. */
static WASMFunctionInstance *tjs__wasm_resolve_func(WASMModuleInstance *module_inst, uint32 ref) {
    TJSWasmInstance *caller = wasm_runtime_get_custom_data((wasm_module_inst_t) module_inst);
    CHECK_NOT_NULL(caller);
    JSRuntime *rt = JS_GetRuntime(caller->ctx);
    TJSWasmState *state = tjs__wasm_state(caller->ctx);

    TJSWasmInstance *i = tjs__wasm_find_instance(state, ref);
    if (!i) {
        return NULL;
    }
    tjs__wasm_enter_memory(state, i->memory);

    if (!i->imported_funcs) {
        i->imported_funcs = js_mallocz_rt(rt, sizeof(*i->imported_funcs) * i->func_count);
        if (!i->imported_funcs) {
            return NULL;
        }
    }

    uint32_t idx = ref - i->func_ref_base;
    TJSWasmImportedFunc *f = i->imported_funcs[idx];
    if (!f) {
        f = js_mallocz_rt(rt, sizeof(*f));
        if (!f) {
            return NULL;
        }
        WASMFunctionInstance *func = &((WASMModuleInstance *) i->module_inst)->e->functions[idx];
        f->import.func_type = tjs__wasm_func_type(func);
        f->func = *func;
        f->func.is_import_func = true;
        f->func.u.func_import = &f->import;
        f->func.import_module_inst = (WASMModuleInstance *) i->module_inst;
        f->func.import_func_inst = func;
        i->imported_funcs[idx] = f;
    }
    return &f->func;
}

/* Make room for `size` elements. Can move t->inst. */
static bool tjs__wasm_reserve_table(TJSWasmTable *t, uint32_t size) {
    if (t->inst && size <= t->capacity) {
        return true;
    }

    uint32_t capacity = t->capacity < WASM_TABLE_MAX_SIZE / 2 ? t->capacity * 2 : WASM_TABLE_MAX_SIZE;
    if (capacity < size || !t->inst) {
        capacity = size;
    }

    TJSWasmTableStorage *storage = tjs__malloc(sizeof(*storage) + sizeof(table_elem_type_t) * capacity);
    if (!storage) {
        return false;
    }

    if (t->inst) {
        WASMTableInstance *old = t->inst;
        memcpy(storage, tjs__wasm_table_storage(old), sizeof(*storage) + sizeof(table_elem_type_t) * old->cur_size);
        /* This is where WAMR looks for the table, for each instruction. */
        TJSWasmState *state = tjs__wasm_state(t->ctx);
        for (uint32_t j = 0; j < state->instance_count; j++) {
            WASMModuleInstance *module_inst = (WASMModuleInstance *) state->instances[j]->module_inst;
            /* One that could not be created has none, but stays until no code is running if it is
             * in dropped_instances. */
            for (uint32_t k = 0; module_inst && k < module_inst->table_count; k++) {
                if (module_inst->tables[k] == old) {
                    module_inst->tables[k] = &storage->inst;
                }
            }
        }
        tjs__free(tjs__wasm_table_storage(old));
    } else {
        memset(storage, 0, sizeof(*storage));
        storage->table = t;
    }

    t->inst = &storage->inst;
    t->capacity = capacity;
    return true;
}

/* table.grow needs more room. */
static WASMTableInstance *tjs__wasm_enlarge_table(WASMTableInstance *inst, uint32 size) {
    TJSWasmTable *t = tjs__wasm_table_storage(inst)->table;
    return tjs__wasm_reserve_table(t, size) ? t->inst : NULL;
}

/* A table of null references. */
static JSValue tjs_new_wasm_table(JSContext *ctx,
                                  uint8_t elem_type,
                                  uint32_t size,
                                  uint32_t maximum,
                                  bool has_maximum) {
    TJSWasmTable *t;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_TABLE));
    if (JS_IsException(obj)) {
        return obj;
    }

    t = js_mallocz(ctx, sizeof(*t));
    if (!t) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    t->ctx = ctx;
    t->has_maximum = has_maximum;

    JS_SetOpaque(obj, t);

    if (maximum > WASM_TABLE_MAX_SIZE) {
        maximum = WASM_TABLE_MAX_SIZE;
    }
    if (size > maximum || !tjs__wasm_reserve_table(t, size)) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowRangeError(ctx, "could not allocate the WebAssembly table");
    }

    WASMTableInstance *inst = t->inst;
    inst->elem_type = elem_type;
    inst->is_host_table = 1;
    inst->cur_size = size;
    inst->max_size = maximum;
    for (uint32_t j = 0; j < size; j++) {
        inst->elems[j] = NULL_REF;
    }

    return obj;
}

static JSValue tjs__wasm_funcref_to_js(JSContext *ctx, uint32_t ref);
static bool tjs__funcref_hold(JSContext *ctx, JSValue js_instance, JSValue js_idx, uint32_t *p_ref);
static void tjs__funcref_unhold(JSContext *ctx, uint32_t ref);

/* `entry` is the { instance, index } that the JS layer has for null and for each WebAssembly
 * function. The caller has the reference until it calls tjs__funcref_unhold. */
static bool tjs__funcref_hold_entry(JSContext *ctx, JSValue entry, uint32_t *p_ref) {
    JSValue js_instance = JS_GetPropertyStr(ctx, entry, "instance");
    JSValue js_idx = JS_GetPropertyStr(ctx, entry, "index");
    bool ok = tjs__funcref_hold(ctx, js_instance, js_idx, p_ref);
    JS_FreeValue(ctx, js_instance);
    JS_FreeValue(ctx, js_idx);
    return ok;
}

/* Convert what an imported JS function returned to a type other than v128, in the form in which
 * WAMR takes it. The caller has a reference until it calls tjs__wasm_give_results. */
static bool tjs__wasm_result_from_js(JSContext *ctx, JSValue val, uint8_t type, uint64_t *result) {
    switch (type) {
        case VALUE_TYPE_I32: {
            int32_t i32;
            if (JS_ToInt32(ctx, &i32, val)) {
                return false;
            }
            *result = (uint64_t) (uint32_t) i32;
            return true;
        }
        case VALUE_TYPE_I64: {
            int64_t i64;
            if (JS_ToBigInt64(ctx, &i64, val)) {
                return false;
            }
            *result = (uint64_t) i64;
            return true;
        }
        case VALUE_TYPE_F32: {
            double f64;
            if (JS_ToFloat64(ctx, &f64, val)) {
                return false;
            }
            union {
                uint32_t i;
                float f;
            } u;
            u.f = (float) f64;
            *result = u.i;
            return true;
        }
        case VALUE_TYPE_F64: {
            double f64;
            if (JS_ToFloat64(ctx, &f64, val)) {
                return false;
            }
            union {
                uint64_t i;
                double f;
            } u;
            u.f = f64;
            *result = u.i;
            return true;
        }
        case VALUE_TYPE_EXTERNREF: {
            uint32_t ref;
            if (!tjs__externref_hold(ctx, val, &ref)) {
                return false;
            }
            /* WAMR takes a pointer. */
            *result = ref == NULL_REF ? 0 : ref;
            return true;
        }
        case VALUE_TYPE_FUNCREF: {
            JSValue entry =
                JS_Call(ctx, TJS_GetRuntime(ctx)->builtins.wasm_funcref_from_js_func, JS_UNDEFINED, 1, &val);
            if (JS_IsException(entry)) {
                return false;
            }
            if (!JS_IsObject(entry)) {
                JS_FreeValue(ctx, entry);
                JS_ThrowTypeError(ctx, "an imported function must return null or a WebAssembly function for a funcref");
                return false;
            }
            uint32_t ref;
            bool ok = tjs__funcref_hold_entry(ctx, entry, &ref);
            JS_FreeValue(ctx, entry);
            if (ok) {
                *result = ref;
            }
            return ok;
        }
        default:
            abort();
    }
}

/* Give up the references in the first `count` results: to the module, or if the call fails, to
 * nobody. Only once all results have been converted, because that can run any JS code, and
 * tjs__wasm_sweep_externrefs doesn't find them until WAMR has written them to the caller's frame. */
static void tjs__wasm_give_results(JSContext *ctx,
                                   const WASMFuncType *type,
                                   const uint64_t *results,
                                   uint32_t count,
                                   bool ok) {
    for (uint32_t i = 0; i < count; i++) {
        uint8_t value_type = type->types[type->param_count + i];
        uint32_t ref = (uint32_t) results[i];
        if (!tjs__wasm_is_ref_type(value_type)) {
            continue;
        }
        if (ok) {
            tjs__wasm_release_ref(JS_GetRuntime(ctx), value_type, ref, false);
        } else if (value_type == VALUE_TYPE_EXTERNREF) {
            tjs__externref_unhold(ctx, ref);
        } else {
            tjs__funcref_unhold(ctx, ref);
        }
    }
}

typedef struct {
    JSValue values;
    uint32_t capacity;
    uint64_t count;
} TJSWasmResultList;

static int tjs__wasm_add_result(JSContext *ctx, JSValue item, void *arg) {
    TJSWasmResultList *list = arg;
    if (list->count < list->capacity &&
        JS_DefinePropertyValueUint32(ctx, list->values, (uint32_t) list->count, JS_DupValue(ctx, item), JS_PROP_C_W_E) <
            0) {
        return -1;
    }
    list->count++;
    return 0;
}

/* The same for a function with several results, which returns an iterable of them. All of
 * them are read before the first one is converted, also if they are too many. */
static bool tjs__wasm_results_from_js(JSContext *ctx, JSValue iterable, const WASMFuncType *type, uint64_t *results) {
    uint32_t count = type->result_count;
    JSValue method = JS_UNDEFINED;
    if (!JS_IsUndefined(iterable) && !JS_IsNull(iterable)) {
        method = JS_GetProperty(ctx, iterable, TJS_GetRuntime(ctx)->builtins.symbol_iterator);
        if (JS_IsException(method)) {
            return false;
        }
    }
    if (!JS_IsFunction(ctx, method)) {
        JS_FreeValue(ctx, method);
        JS_ThrowTypeError(ctx, "an imported function with %u results must return an iterable", (unsigned) count);
        return false;
    }

    TJSWasmResultList list = { JS_NewArray(ctx), count, 0 };
    bool ok = !JS_IsException(list.values) && tjs_iterate(ctx, iterable, method, tjs__wasm_add_result, &list) == 0;
    JS_FreeValue(ctx, method);
    if (ok && list.count != count) {
        JS_ThrowTypeError(ctx, "an imported function with %u results returned %" PRIu64, (unsigned) count, list.count);
        ok = false;
    }
    uint32_t converted = 0;
    while (ok && converted < count) {
        JSValue val = JS_GetPropertyUint32(ctx, list.values, converted);
        ok = tjs__wasm_result_from_js(ctx, val, type->types[type->param_count + converted], &results[converted]);
        JS_FreeValue(ctx, val);
        if (ok) {
            converted++;
        }
    }
    tjs__wasm_give_results(ctx, type, results, converted, ok);
    JS_FreeValue(ctx, list.values);
    return ok;
}

static TJSWasmInstance *tjs__wasm_exec_env_instance(wasm_exec_env_t exec_env) {
    TJSWasmInstance *i = wasm_runtime_get_custom_data(wasm_runtime_get_module_inst(exec_env));
    CHECK_NOT_NULL(i);
    return i;
}

static TJSRuntime *tjs__wasm_exec_env_runtime(wasm_exec_env_t exec_env) {
    return TJS_GetRuntime(tjs__wasm_exec_env_instance(exec_env)->ctx);
}

/* WAMR calls this and the next one around every WASI call that can wait in the system. Its own
 * versions do nothing without its thread manager, so CMakeLists.txt leaves them out. */
bool wasm_runtime_begin_blocking_op(wasm_exec_env_t exec_env) {
    TJSRuntime *qrt = tjs__wasm_exec_env_runtime(exec_env);

    /* In this order: worker_reap() sets `terminating` first and then looks at in_blocking_op,
     * so at least one of the two threads notices the other. */
    atomic_store(&qrt->in_blocking_op, true);
    if (atomic_load(&qrt->terminating)) {
        wasm_runtime_end_blocking_op(exec_env);
        return false;
    }
    return true;
}

void wasm_runtime_end_blocking_op(wasm_exec_env_t exec_env) {
    TJSRuntime *qrt = tjs__wasm_exec_env_runtime(exec_env);

    atomic_store(&qrt->in_blocking_op, false);
    if (atomic_load(&qrt->terminating)) {
        /* Otherwise the module goes on until its next branch, and can call JS. */
        wasm_runtime_set_exception(wasm_runtime_get_module_inst(exec_env), "interrupted");
    }
}

/* Replaces WAMR's proc_exit(). That one leaves the rest to whoever called into WASM, who can't
 * know what to do: the call can have gone on to this instance from another one, which has the
 * options of another WASI object, or none. */
static void tjs__wasi_proc_exit(wasm_exec_env_t exec_env, uint32_t code) {
    TJSWasmInstance *inst = tjs__wasm_exec_env_instance(exec_env);

    if (inst->returns_on_exit) {
        TJSWasmState *state = tjs__wasm_state(inst->ctx);
        CHECK(JS_IsUndefined(state->wasi_exit_options));
        state->wasi_exit_options = JS_DupValue(inst->ctx, inst->wasi_options);
        state->wasi_exit_code = code;
        wasm_runtime_set_exception(inst->module_inst, "wasi proc exit");
        return;
    }

    tjs__runtime_exit(TJS_GetRuntime(inst->ctx), (int) code);
    /* A worker gets here. tjs__wasm_throw does the rest, as after terminate(). */
    wasm_runtime_set_exception(inst->module_inst, "interrupted");
}

/* What implements a WASI function, for which WAMR has `func`. */
static void *tjs__wasi_native(const char *name, void *func) {
    return strcmp(name, "proc_exit") == 0 ? (void *) tjs__wasi_proc_exit : func;
}

/* What JS sees as the value that WAMR passes to an imported function. */
static JSValue tjs__wasm_import_arg_to_js(JSContext *ctx, uint8_t type, uint64_t arg) {
    switch (type) {
        case VALUE_TYPE_I32:
            return JS_NewInt32(ctx, (int32_t) arg);
        case VALUE_TYPE_I64:
            return JS_NewBigInt64(ctx, (int64_t) arg);
        case VALUE_TYPE_F32: {
            union {
                uint32_t i;
                float f;
            } u;
            u.i = (uint32_t) arg;
            return JS_NewFloat64(ctx, (double) u.f);
        }
        case VALUE_TYPE_F64: {
            union {
                uint64_t i;
                double f;
            } u;
            u.i = arg;
            return JS_NewFloat64(ctx, u.f);
        }
        case VALUE_TYPE_EXTERNREF:
            return tjs__externref_value(ctx, (uint32_t) arg);
        case VALUE_TYPE_FUNCREF: {
            JSValue val = tjs__wasm_funcref_to_js(ctx, (uint32_t) arg);
            if (!JS_IsArray(val)) {
                return val;
            }
            JSValue fn = JS_Call(ctx, TJS_GetRuntime(ctx)->builtins.wasm_funcref_to_js_func, JS_UNDEFINED, 1, &val);
            JS_FreeValue(ctx, val);
            return fn;
        }
        default:
            abort();
    }
}

/* An import can return any number of values before the outermost call ends. Give up those that no
 * frame of WASM code has. The frames don't tell which cells are references, so every cell with
 * the number of one counts as one. */
static void tjs__wasm_sweep_externrefs(JSContext *ctx) {
    TJSWasmState *state = tjs__wasm_state(ctx);

    for (uint32_t j = 0; j < state->instance_count; j++) {
        const WASMExecEnv *exec_env = state->instances[j]->exec_env;
        if (!exec_env) {
            continue;
        }
        const uint32_t *end = (const uint32_t *) exec_env->wasm_stack.top;
        for (const uint32_t *cell = (const uint32_t *) exec_env->wasm_stack.bottom; cell < end; cell++) {
            TJSWasmExternref *r = tjs__externref_get(state, *cell);
            if (r && r->is_dropped) {
                r->is_in_use = true;
            }
        }
    }

    tjs__wasm_free_dropped_externrefs(JS_GetRuntime(ctx), state);
}

/* Save the JS exception so that tjs__wasm_throw can throw it again. */
static void tjs__wasm_fail_import(JSContext *ctx, wasm_exec_env_t exec_env) {
    TJSWasmState *state = tjs__wasm_state(ctx);
    CHECK(!state->has_pending_exception);
    state->pending_exception = JS_GetException(ctx);
    state->has_pending_exception = true;
    wasm_runtime_set_exception(wasm_runtime_get_module_inst(exec_env), "imported function threw an exception");
}

/* For an imported function that takes or returns a v128. */
static void tjs__wasm_v128_import(wasm_exec_env_t exec_env, uint64_t *args) {
    JSContext *ctx = tjs__wasm_exec_env_instance(exec_env)->ctx;
    JS_ThrowTypeError(ctx, "an imported function cannot take or return a v128");
    tjs__wasm_fail_import(ctx, exec_env);
}

/* Raw native trampoline: called by WAMR, forwards to a JS function. */
static void tjs__wasm_import_trampoline(wasm_exec_env_t exec_env, uint64_t *args) {
    const WASMFunctionImport *import = wasm_runtime_get_function_attachment(exec_env);
    CHECK_NOT_NULL(import);

    TJSWasmInstance *inst = tjs__wasm_exec_env_instance(exec_env);
    CHECK(import >= inst->func_imports && import < inst->func_imports + inst->import_func_count);

    JSContext *ctx = inst->ctx;
    const WASMFuncType *type = import->func_type;
    JSValue func = inst->import_funcs[import - inst->func_imports];

    /* A `memory.grow` instruction earlier in this same wasm call can have changed
     * the size. JS must not see the old memory.buffer, which has to be detached by
     * the time that the instruction is done. */
    tjs__wasm_drop_changed_memory_buffers(ctx);

    const TJSWasmState *state = tjs__wasm_state(ctx);
    if (state->dropped_externref_count >= state->dropped_externref_limit) {
        tjs__wasm_sweep_externrefs(ctx);
    }

    uint32_t param_count = type->param_count;
    uint32_t converted = 0;
    JSValue ret = JS_EXCEPTION;

    /* Convert WASM args to JS values. The module decides how many there are. */
    JSValue stack_args[TJS__WASM_STACK_ARGS];
    JSValue *js_args = stack_args;
    if (param_count > countof(stack_args)) {
        js_args = js_malloc(ctx, sizeof(*js_args) * param_count);
    }
    if (js_args) {
        while (converted < param_count) {
            JSValue arg = tjs__wasm_import_arg_to_js(ctx, type->types[converted], args[converted]);
            if (JS_IsException(arg)) {
                break;
            }
            js_args[converted++] = arg;
        }
        if (converted == param_count) {
            ret = JS_Call(ctx, func, JS_UNDEFINED, (int) param_count, js_args);
        }
        for (uint32_t i = 0; i < converted; i++) {
            JS_FreeValue(ctx, js_args[i]);
        }
        if (js_args != stack_args) {
            js_free(ctx, js_args);
        }
    }

    bool ok = !JS_IsException(ret);
    if (ok && type->result_count == 1) {
        ok = tjs__wasm_result_from_js(ctx, ret, type->types[param_count], &args[0]);
        if (ok) {
            tjs__wasm_give_results(ctx, type, args, 1, true);
        }
    } else if (ok && type->result_count > 1) {
        ok = tjs__wasm_results_from_js(ctx, ret, type, args);
    }
    JS_FreeValue(ctx, ret);
    if (!ok) {
        tjs__wasm_fail_import(ctx, exec_env);
    }
}

/* What a WASI object gives to one instance, in the form that WAMR takes. */
typedef struct {
    bool is_given;
    bool returns_on_exit;
    char **argv;
    uint32_t argc;
    char **env;
    uint32_t env_count;
    char **map_dir_list;
    uint32_t map_dir_count;
    int64_t stdin_handle;
    int64_t stdout_handle;
    int64_t stderr_handle;
} TJSWasiOptions;

static const TJSWasiOptions tjs__no_wasi_options = { .stdin_handle = -1, .stdout_handle = -1, .stderr_handle = -1 };

/* Convert a non-negative integer fd from JS into a raw host handle for WAMR.
 * Returns true on success; *handle is set to -1 to mean "use the embedder's
 * default stdio" when js_fd is undefined (WAMR reads that as STDIN_FILENO/etc.
 * on POSIX and INVALID_HANDLE_VALUE on Windows). */
static bool tjs__wasi_fd_to_handle(JSContext *ctx, JSValue js_fd, int64_t *handle) {
    if (JS_IsUndefined(js_fd)) {
        *handle = -1;
        return true;
    }

    int32_t fd;
    if (JS_ToInt32(ctx, &fd, js_fd)) {
        return false;
    }
    if (fd < 0) {
        JS_ThrowTypeError(ctx, "WASI stdio fd must be a non-negative integer");
        return false;
    }

    /* Our fds are libuv uv_file descriptors. uv_get_osfhandle is the documented
     * inverse of how libuv mints them and yields exactly WAMR's
     * os_raw_file_handle type: the int fd on POSIX, the OS HANDLE on Windows. */
    uv_os_fd_t os_handle = uv_get_osfhandle(fd);

    /* INVALID_HANDLE_VALUE is (HANDLE)-1 on Windows; on POSIX uv_get_osfhandle
     * returns the fd unchanged (always >= 0 here), so this only trips on a bad
     * Windows handle. */
    if ((intptr_t) os_handle == -1) {
        JS_ThrowTypeError(ctx, "WASI stdio fd does not map to a valid OS handle");
        return false;
    }

    *handle = (int64_t) (intptr_t) os_handle;
    return true;
}

static void tjs__wasi_free_strings(JSContext *ctx, char **strings, uint32_t count) {
    for (uint32_t i = 0; strings && i < count; i++) {
        js_free(ctx, strings[i]);
    }
    js_free(ctx, strings);
}

static void tjs__wasi_options_free(JSContext *ctx, TJSWasiOptions *options) {
    tjs__wasi_free_strings(ctx, options->argv, options->argc);
    tjs__wasi_free_strings(ctx, options->env, options->env_count);
    tjs__wasi_free_strings(ctx, options->map_dir_list, options->map_dir_count);
}

static bool tjs__wasi_parse_lists(JSContext *ctx,
                                  JSValue js_args,
                                  JSValue js_env,
                                  JSValue js_preopens,
                                  TJSWasiOptions *options) {
    /* Parse args array */
    if (JS_IsArray(js_args)) {
        JSValue js_length = JS_GetPropertyStr(ctx, js_args, "length");
        uint64_t len;
        if (JS_ToIndex(ctx, &len, js_length)) {
            JS_FreeValue(ctx, js_length);
            return false;
        }
        JS_FreeValue(ctx, js_length);

        options->argv = js_mallocz(ctx, sizeof(*options->argv) * (len + 1));
        if (!options->argv) {
            return false;
        }
        options->argc = (uint32_t) len;

        for (uint32_t i = 0; i < len; i++) {
            JSValue v = JS_GetPropertyUint32(ctx, js_args, i);
            if (JS_IsException(v)) {
                return false;
            }
            const char *arg_str = JS_ToCString(ctx, v);
            JS_FreeValue(ctx, v);
            if (!arg_str) {
                return false;
            }
            options->argv[i] = js_strdup(ctx, arg_str);
            JS_FreeCString(ctx, arg_str);
            if (!options->argv[i]) {
                return false;
            }
        }
    }

    /* Parse env object */
    if (JS_IsObject(js_env) && !JS_IsNull(js_env)) {
        JSPropertyEnum *ptab;
        uint32_t plen;
        if (JS_GetOwnPropertyNames(ctx, &ptab, &plen, js_env, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY)) {
            return false;
        }

        options->env = js_mallocz(ctx, sizeof(*options->env) * (plen + 1));
        if (!options->env) {
            JS_FreePropertyEnum(ctx, ptab, plen);
            return false;
        }
        options->env_count = plen;

        for (uint32_t i = 0; i < plen; i++) {
            JSValue prop = JS_GetProperty(ctx, js_env, ptab[i].atom);
            if (JS_IsException(prop)) {
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            const char *key = JS_AtomToCString(ctx, ptab[i].atom);
            const char *value = JS_ToCString(ctx, prop);
            JS_FreeValue(ctx, prop);
            if (!key || !value) {
                JS_FreeCString(ctx, key);
                JS_FreeCString(ctx, value);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            size_t entry_len = strlen(key) + strlen(value) + 2; /* KEY=VALUE\0 */
            options->env[i] = js_malloc(ctx, entry_len);
            if (!options->env[i]) {
                JS_FreeCString(ctx, key);
                JS_FreeCString(ctx, value);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            snprintf(options->env[i], entry_len, "%s=%s", key, value);
            JS_FreeCString(ctx, key);
            JS_FreeCString(ctx, value);
        }
        JS_FreePropertyEnum(ctx, ptab, plen);
    }

    /* Parse preopens object - format: { "/guest": "/host" } -> "guest::host" */
    if (JS_IsObject(js_preopens) && !JS_IsNull(js_preopens)) {
        JSPropertyEnum *ptab;
        uint32_t plen;
        if (JS_GetOwnPropertyNames(ctx, &ptab, &plen, js_preopens, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY)) {
            return false;
        }

        options->map_dir_list = js_mallocz(ctx, sizeof(*options->map_dir_list) * (plen + 1));
        if (!options->map_dir_list) {
            JS_FreePropertyEnum(ctx, ptab, plen);
            return false;
        }
        options->map_dir_count = plen;

        for (uint32_t i = 0; i < plen; i++) {
            JSValue prop = JS_GetProperty(ctx, js_preopens, ptab[i].atom);
            if (JS_IsException(prop)) {
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            const char *guest_path = JS_AtomToCString(ctx, ptab[i].atom);
            const char *host_path = tjs_to_cstring_without_nul(ctx, prop, "path");
            JS_FreeValue(ctx, prop);
            if (!guest_path || !host_path) {
                JS_FreeCString(ctx, guest_path);
                JS_FreeCString(ctx, host_path);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            /* Format: guest_path::host_path */
            size_t entry_len = strlen(guest_path) + strlen(host_path) + 3; /* guest::host\0 */
            options->map_dir_list[i] = js_malloc(ctx, entry_len);
            if (!options->map_dir_list[i]) {
                JS_FreeCString(ctx, guest_path);
                JS_FreeCString(ctx, host_path);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return false;
            }
            snprintf(options->map_dir_list[i], entry_len, "%s::%s", guest_path, host_path);
            JS_FreeCString(ctx, guest_path);
            JS_FreeCString(ctx, host_path);
        }
        JS_FreePropertyEnum(ctx, ptab, plen);
    }

    return true;
}

/* `js_options` has args, env, preopens, stdin, stdout, stderr and returnOnExit, or is undefined
 * for an instance without WASI. */
static bool tjs__wasi_options_init(JSContext *ctx, JSValue js_options, TJSWasiOptions *options) {
    *options = tjs__no_wasi_options;

    if (JS_IsUndefined(js_options)) {
        return true;
    }
    options->is_given = true;

    JSValue js_args = JS_GetPropertyStr(ctx, js_options, "args");
    JSValue js_env = JS_GetPropertyStr(ctx, js_options, "env");
    JSValue js_preopens = JS_GetPropertyStr(ctx, js_options, "preopens");
    JSValue js_stdin = JS_GetPropertyStr(ctx, js_options, "stdin");
    JSValue js_stdout = JS_GetPropertyStr(ctx, js_options, "stdout");
    JSValue js_stderr = JS_GetPropertyStr(ctx, js_options, "stderr");
    JSValue js_return_on_exit = JS_GetPropertyStr(ctx, js_options, "returnOnExit");
    options->returns_on_exit = JS_ToBool(ctx, js_return_on_exit);

    bool ok = !JS_HasException(ctx) && tjs__wasi_fd_to_handle(ctx, js_stdin, &options->stdin_handle) &&
              tjs__wasi_fd_to_handle(ctx, js_stdout, &options->stdout_handle) &&
              tjs__wasi_fd_to_handle(ctx, js_stderr, &options->stderr_handle) &&
              tjs__wasi_parse_lists(ctx, js_args, js_env, js_preopens, options);

    JS_FreeValue(ctx, js_args);
    JS_FreeValue(ctx, js_env);
    JS_FreeValue(ctx, js_preopens);
    JS_FreeValue(ctx, js_stdin);
    JS_FreeValue(ctx, js_stdout);
    JS_FreeValue(ctx, js_stderr);
    JS_FreeValue(ctx, js_return_on_exit);

    if (!ok) {
        tjs__wasi_options_free(ctx, options);
    }
    return ok;
}

/* WAMR keeps the pointers in the module until the next call, but only copies from them
 * when it instantiates the module. */
static void tjs__wasi_options_set(TJSWasmModule *m, const TJSWasiOptions *options) {
    wasm_runtime_set_wasi_args_ex(m->module,
                                  NULL,
                                  0, /* dir_list - not used, we use map_dir_list */
                                  (const char **) options->map_dir_list,
                                  options->map_dir_count,
                                  (const char **) options->env,
                                  options->env_count,
                                  options->argv,
                                  (int) options->argc,
                                  options->stdin_handle,
                                  options->stdout_handle,
                                  options->stderr_handle);
}

/* Convert argument `idx` of a call of the instance, for a parameter of type funcref. The JS
 * layer passes the { instance, index } of null or a WebAssembly function, and undefined for
 * anything else. */
static bool tjs__wasm_funcref_arg(JSContext *ctx, uint32_t idx, JSValue arg, wasm_val_t *val) {
    if (!JS_IsObject(arg)) {
        JS_ThrowTypeError(ctx, "argument %u must be null or a WebAssembly function", (unsigned) idx);
        return false;
    }

    uint32_t ref;
    bool ok = tjs__funcref_hold_entry(ctx, arg, &ref);
    if (ok) {
        val->kind = WASM_FUNCREF;
        val->of.i32 = (int32_t) ref;
    }
    return ok;
}

static JSValue tjs__wasm_result_to_js(JSContext *ctx, wasm_valkind_t type, const wasm_val_t *val) {
    switch (type) {
        case WASM_EXTERNREF:
            return tjs__externref_value(ctx, (uint32_t) val->of.foreign);
        case WASM_FUNCREF:
            /* WAMR returns it as an i32. */
            return tjs__wasm_funcref_to_js(ctx, (uint32_t) val->of.i32);
        default:
            return tjs__wasm_val_to_js(ctx, val);
    }
}

/* Funcrefs are what the JS layer has instead of a function: see tjs__wasm_funcref_arg for the
 * arguments, and tjs__wasm_funcref_to_js for the results. */
static JSValue tjs__call_wasm_func_inst(JSContext *ctx,
                                        TJSWasmInstance *inst,
                                        wasm_function_inst_t func,
                                        int argc,
                                        JSValue *argv) {
    const WASMFuncType *type = tjs__wasm_func_type(func);
    if (tjs__wasm_has_type(type, VALUE_TYPE_V128)) {
        return JS_ThrowTypeError(ctx, "JS cannot call a function that takes or returns a v128");
    }

    uint32_t param_count = type->param_count;
    uint32_t result_count = type->result_count;
    const uint8_t *param_types = type->types;
    const uint8_t *result_types = type->types + param_count;

    JSValue ret = JS_EXCEPTION;
    uint32_t converted = 0;

    /* The module decides how many there are. */
    wasm_val_t stack_params[TJS__WASM_STACK_ARGS];
    wasm_val_t stack_results[TJS__WASM_STACK_RESULTS];
    JSValue stack_rets[TJS__WASM_STACK_RESULTS];
    wasm_val_t *params = stack_params;
    wasm_val_t *results = stack_results;
    JSValue *rets = stack_rets;
    if (param_count > countof(stack_params)) {
        params = js_malloc(ctx, sizeof(*params) * param_count);
        if (!params) {
            goto done;
        }
    }
    if (result_count > countof(stack_results)) {
        results = js_malloc(ctx, sizeof(*results) * result_count);
        if (!results) {
            goto done;
        }
        rets = js_malloc(ctx, sizeof(*rets) * result_count);
        if (!rets) {
            goto done;
        }
    }

    for (; converted < param_count; converted++) {
        uint32_t j = converted;
        JSValue arg = (int) j < argc ? argv[j] : JS_UNDEFINED;
        wasm_valkind_t kind = tjs__wasm_value_type(param_types[j])->kind;
        if (kind == WASM_FUNCREF) {
            if (!tjs__wasm_funcref_arg(ctx, j, arg, &params[j])) {
                goto done;
            }
        } else if (!tjs__js_to_wasm_val(ctx, arg, kind, &params[j])) {
            goto done;
        }
    }

    WASMModuleInstance *previous = tjs__wasm_enter(ctx, inst);
    bool ok = wasm_runtime_call_wasm_a(inst->exec_env, func, result_count, results, param_count, params);
    /* Now, because an externref in the results is only valid until something drops it. */
    for (uint32_t j = 0; ok && j < result_count; j++) {
        rets[j] = tjs__wasm_result_to_js(ctx, tjs__wasm_value_type(result_types[j])->kind, &results[j]);
    }
    tjs__wasm_leave(ctx, inst, previous);

    if (!ok) {
        ret = tjs__wasm_throw(ctx, inst, "call failed");
    } else if (result_count == 0) {
        ret = JS_UNDEFINED;
    } else if (result_count == 1) {
        ret = rets[0];
    } else {
        ret = JS_NewArrayFrom(ctx, (int) result_count, rets);
    }

done:
    for (uint32_t j = 0; j < converted; j++) {
        if (param_types[j] == VALUE_TYPE_EXTERNREF) {
            tjs__externref_unhold(ctx, (uint32_t) params[j].of.foreign);
        } else if (param_types[j] == VALUE_TYPE_FUNCREF) {
            tjs__funcref_unhold(ctx, (uint32_t) params[j].of.i32);
        }
    }
    if (params != stack_params) {
        js_free(ctx, params);
    }
    if (results != stack_results) {
        js_free(ctx, results);
    }
    if (rets != stack_rets) {
        js_free(ctx, rets);
    }
    return ret;
}

static JSValue tjs_wasm_callfunction(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, this_val);
    if (!i) {
        return JS_EXCEPTION;
    }

    const char *fname = JS_ToCString(ctx, argv[0]);
    if (!fname) {
        return JS_EXCEPTION;
    }

    wasm_function_inst_t func = wasm_runtime_lookup_function(i->module_inst, fname);
    if (!func) {
        JS_FreeCString(ctx, fname);
        return tjs_throw_wasm_error(ctx, "RuntimeError", "function not found");
    }
    JS_FreeCString(ctx, fname);

    return tjs__call_wasm_func_inst(ctx, i, func, argc - 1, argv + 1);
}

static JSValue tjs_wasm_moduleexports(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    JSValue exports = JS_NewArray(ctx);
    if (JS_IsException(exports)) {
        return exports;
    }

    int32_t export_count = wasm_runtime_get_export_count(m->module);
    if (export_count < 0) {
        return exports;  // Return empty array on error
    }

    uint32_t j = 0;
    for (int32_t idx = 0; idx < export_count; idx++) {
        wasm_export_t export_type;
        wasm_runtime_get_export_type(m->module, idx, &export_type);

        const char *kind_str = NULL;

        switch (export_type.kind) {
            case WASM_IMPORT_EXPORT_KIND_FUNC:
                kind_str = "function";
                break;
            case WASM_IMPORT_EXPORT_KIND_MEMORY:
                kind_str = "memory";
                break;
            case WASM_IMPORT_EXPORT_KIND_TABLE:
                kind_str = "table";
                break;
            case WASM_IMPORT_EXPORT_KIND_GLOBAL:
                kind_str = "global";
                break;
        }

        if (kind_str) {
            JSValue item = JS_NewObjectProto(ctx, JS_NULL);
            JS_DefinePropertyValueStr(ctx, item, "name", JS_NewString(ctx, export_type.name), JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, item, "kind", JS_NewString(ctx, kind_str), JS_PROP_C_W_E);
            JS_DefinePropertyValueUint32(ctx, exports, j, item, JS_PROP_C_W_E);
            j++;
        }
    }

    return exports;
}

static JSValue tjs_wasm_moduleimports(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    JSValue imports = JS_NewArray(ctx);
    if (JS_IsException(imports)) {
        return imports;
    }

    int32_t import_count = wasm_runtime_get_import_count(m->module);
    if (import_count < 0) {
        return imports;
    }

    for (int32_t idx = 0; idx < import_count; idx++) {
        wasm_import_t import_type;
        wasm_runtime_get_import_type(m->module, idx, &import_type);

        const char *kind_str = NULL;

        switch (import_type.kind) {
            case WASM_IMPORT_EXPORT_KIND_FUNC:
                kind_str = "function";
                break;
            case WASM_IMPORT_EXPORT_KIND_MEMORY:
                kind_str = "memory";
                break;
            case WASM_IMPORT_EXPORT_KIND_TABLE:
                kind_str = "table";
                break;
            case WASM_IMPORT_EXPORT_KIND_GLOBAL:
                kind_str = "global";
                break;
        }

        if (kind_str) {
            JSValue item = JS_NewObjectProto(ctx, JS_NULL);
            JS_DefinePropertyValueStr(ctx, item, "module", JS_NewString(ctx, import_type.module_name), JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, item, "name", JS_NewString(ctx, import_type.name), JS_PROP_C_W_E);
            JS_DefinePropertyValueStr(ctx, item, "kind", JS_NewString(ctx, kind_str), JS_PROP_C_W_E);
            JS_DefinePropertyValueUint32(ctx, imports, idx, item, JS_PROP_C_W_E);
        }
    }

    return imports;
}

/* Link an imported function to the one of WASI with this name, if the module declares the type
 * that WAMR has for it. Both versions of WASI have the same functions there. */
static bool tjs__wasi_link_function(WASMFunctionImport *import, const char *name) {
    /* WAMR doesn't notice additional results. */
    if (import->func_type->result_count > 1) {
        return false;
    }

    void *func = wasm_native_resolve_symbol("wasi_snapshot_preview1",
                                            name,
                                            import->func_type,
                                            &import->signature,
                                            &import->attachment,
                                            &import->call_conv_raw);
    if (!func) {
        return false;
    }
    import->func_ptr_linked = tjs__wasi_native(name, func);
    return true;
}

/* Link each imported function to the JS function for it, or to the one of WASI that JS names.
 * By position and not by name: a module can import the same name twice with different types,
 * and must not get WASI for the one that doesn't fit the JS function. */
static bool tjs__wasm_link_functions(JSContext *ctx,
                                     TJSWasmModule *m,
                                     TJSWasmInstance *inst,
                                     JSValue funcs,
                                     JSValue wasi_names,
                                     bool has_wasi) {
    WASMModule *module = (WASMModule *) m->module;
    uint32_t n = module->import_function_count;

    if (n == 0) {
        return true;
    }

    inst->import_funcs = js_malloc(ctx, sizeof(*inst->import_funcs) * n);
    inst->func_imports = js_malloc(ctx, sizeof(*inst->func_imports) * n);
    if (!inst->import_funcs || !inst->func_imports) {
        return false;
    }

    for (uint32_t j = 0; j < n; j++) {
        WASMFunctionImport *import = &inst->func_imports[j];
        *import = module->import_functions[j].u.function;

        inst->import_funcs[j] = JS_UNDEFINED;
        inst->import_func_count++;

        JSValue js_name = JS_GetPropertyUint32(ctx, wasi_names, j);
        if (JS_IsException(js_name)) {
            return false;
        }
        if (has_wasi && JS_IsString(js_name)) {
            const char *name = JS_ToCString(ctx, js_name);
            JS_FreeValue(ctx, js_name);
            if (!name) {
                return false;
            }
            bool is_linked = tjs__wasi_link_function(import, name);
            JS_FreeCString(ctx, name);
            if (is_linked) {
                continue;
            }
        } else {
            JS_FreeValue(ctx, js_name);
        }

        JSValue func = JS_GetPropertyUint32(ctx, funcs, j);
        if (JS_IsException(func)) {
            return false;
        }
        if (JS_IsFunction(ctx, func)) {
            inst->import_funcs[j] = func;
            import->func_ptr_linked = tjs__wasm_has_type(import->func_type, VALUE_TYPE_V128)
                                          ? tjs__wasm_v128_import
                                          : tjs__wasm_import_trampoline;
            import->signature = NULL;
            import->attachment = import;
            import->call_conv_raw = true;
        } else {
            JS_FreeValue(ctx, func);
            char msg[TJS__WASM_ERROR_BUF_SIZE];
            snprintf(msg,
                     sizeof(msg),
                     "WebAssembly.Instance(): Import #%s#%s is not a function",
                     import->module_name,
                     import->field_name);
            tjs_throw_wasm_error(ctx, "LinkError", msg);
            return false;
        }
    }

    return true;
}

/* Hand WAMR the global imports of the instance that is about to be created. It
 * keeps them in the module, but reads them before it runs any code, so a start
 * function that instantiates the module again doesn't affect this instance.
 * Every field is written each time: the pointers of the previous instantiation
 * may be dangling by now. */
static bool tjs__wasm_link_globals(JSContext *ctx, TJSWasmModule *m, TJSWasmInstance *inst, JSValue globals) {
    WASMModule *module = (WASMModule *) m->module;
    uint32_t n = module->import_global_count;

    if (n == 0) {
        return true;
    }

    inst->import_globals = js_malloc(ctx, sizeof(*inst->import_globals) * n);
    if (!inst->import_globals) {
        return false;
    }
    for (uint32_t j = 0; j < n; j++) {
        inst->import_globals[j] = JS_UNDEFINED;
    }
    inst->import_global_count = n;

    for (uint32_t j = 0; j < n; j++) {
        WASMGlobalImport *imp = &module->import_globals[j].u.global;
        JSValue val = JS_GetPropertyUint32(ctx, globals, j);
        if (JS_IsException(val)) {
            return false;
        }

        imp->is_linked = !JS_IsUndefined(val);
        imp->host_module_inst = NULL;
        imp->host_global_inst = NULL;

        if (JS_IsUndefined(val)) {
            /* WAMR refuses it. */
            continue;
        }
        if (JS_IsObject(val)) {
            TJSWasmGlobal *g = tjs_wasm_global_get(ctx, val);
            CHECK_NOT_NULL(g);
            /* Anything else would access memory out of bounds. */
            CHECK_EQ(g->global->type, imp->type.val_type);
            CHECK_EQ(g->global->is_mutable, imp->type.is_mutable);
            if (imp->type.is_mutable) {
                imp->host_module_inst = g->module_inst;
                imp->host_global_inst = g->global;
                inst->import_globals[j] = val;
                continue;
            }
            memcpy(&imp->global_data_linked, tjs__wasm_global_data(g), wasm_value_type_size(imp->type.val_type));
        } else {
            wasm_val_t v;
            CHECK(JS_IsNumber(val) || JS_IsBigInt(val));
            CHECK(!imp->type.is_mutable);
            /* Fails if JS code has replaced BigInt.asIntN() or Math.fround(). */
            if (!tjs__js_to_wasm_val(ctx, val, tjs__wasm_value_type(imp->type.val_type)->kind, &v)) {
                JS_FreeValue(ctx, val);
                return false;
            }
            memcpy(&imp->global_data_linked, &v.of, wasm_value_type_size(imp->type.val_type));
        }
        JS_FreeValue(ctx, val);
    }

    return true;
}

/* What the module declares about its memory, or NULL if it has none. WAMR
 * doesn't load a module with more than one. */
static WASMMemory *tjs__wasm_memory_type(TJSWasmModule *m) {
    WASMModule *module = (WASMModule *) m->module;
    if (module->import_memory_count > 0) {
        return &module->import_memories[0].u.memory.mem_type;
    }
    return module->memory_count > 0 ? &module->memories[0] : NULL;
}

/* Check the imported memory against the declaration of the module, by the rules
 * of the specification. Throws and returns false if it doesn't match. */
static bool tjs__wasm_check_memory_import(JSContext *ctx, TJSWasmModule *m, const TJSWasmMemory *mem) {
    const WASMMemoryImport *imp = &((WASMModule *) m->module)->import_memories[0].u.memory;
    const WASMMemory *type = &imp->mem_type;
    char reason[128];
    char msg[TJS__WASM_ERROR_BUF_SIZE];

    if (!mem) {
        snprintf(reason, sizeof(reason), "is not a memory");
    } else if (mem->inst.cur_page_count < type->init_page_count) {
        snprintf(reason,
                 sizeof(reason),
                 "has %u pages, but the module needs at least %u",
                 (unsigned) mem->inst.cur_page_count,
                 (unsigned) type->init_page_count);
    } else if ((type->flags & MAX_PAGE_COUNT_FLAG) && !mem->has_maximum) {
        snprintf(reason,
                 sizeof(reason),
                 "has no maximum, but the module declares one of %u pages",
                 (unsigned) type->max_page_count);
    } else if ((type->flags & MAX_PAGE_COUNT_FLAG) && mem->maximum > type->max_page_count) {
        snprintf(reason,
                 sizeof(reason),
                 "has a maximum of %u pages, but the module declares one of %u",
                 (unsigned) mem->maximum,
                 (unsigned) type->max_page_count);
    } else {
        return true;
    }

    snprintf(msg, sizeof(msg), "WebAssembly.Instance(): Import #%s#%s %s", imp->module_name, imp->field_name, reason);
    tjs_throw_wasm_error(ctx, "LinkError", msg);
    return false;
}

/* Give the instance its memory: the imported one, or a new one of the declared size. */
static bool tjs__wasm_init_memory(JSContext *ctx, TJSWasmModule *m, TJSWasmInstance *inst, JSValue import) {
    const WASMMemory *type = tjs__wasm_memory_type(m);
    if (!type) {
        return true;
    }

    if (((WASMModule *) m->module)->import_memory_count > 0) {
        TJSWasmMemory *mem = NULL;
        if (!JS_IsUndefined(import)) {
            mem = tjs_wasm_memory_get(ctx, import);
            CHECK_NOT_NULL(mem);
        }
        if (!tjs__wasm_check_memory_import(ctx, m, mem)) {
            return false;
        }
        inst->memory_obj = JS_DupValue(ctx, import);
    } else {
        JSValue obj =
            tjs_new_wasm_memory(ctx, type->init_page_count, type->max_page_count, type->flags & MAX_PAGE_COUNT_FLAG);
        if (JS_IsException(obj)) {
            return false;
        }
        inst->memory_obj = obj;
    }

    inst->memory = tjs_wasm_memory_get(ctx, inst->memory_obj);
    inst->memory->ref_count++;
    return true;
}

/* What the module declares about a table, by WAMR's index. */
static WASMTableType *tjs__wasm_table_type(TJSWasmModule *m, uint32_t idx) {
    WASMModule *module = (WASMModule *) m->module;
    if (idx < module->import_table_count) {
        return &module->import_tables[idx].u.table.table_type;
    }
    return &module->tables[idx - module->import_table_count].table_type;
}

/* Like tjs__wasm_check_memory_import, for a table import. */
static bool tjs__wasm_check_table_import(JSContext *ctx, TJSWasmModule *m, uint32_t idx, const TJSWasmTable *t) {
    const WASMTableImport *imp = &((WASMModule *) m->module)->import_tables[idx].u.table;
    const WASMTableType *type = &imp->table_type;
    char reason[128];
    char msg[TJS__WASM_ERROR_BUF_SIZE];

    if (!t) {
        snprintf(reason, sizeof(reason), "is not a table");
    } else if (t->inst->elem_type != type->elem_type) {
        snprintf(reason,
                 sizeof(reason),
                 "is a table of %s, but the module declares one of %s",
                 tjs__wasm_value_type(t->inst->elem_type)->name,
                 tjs__wasm_value_type(type->elem_type)->name);
    } else if (t->inst->cur_size < type->init_size) {
        snprintf(reason,
                 sizeof(reason),
                 "has %u elements, but the module needs at least %u",
                 (unsigned) t->inst->cur_size,
                 (unsigned) type->init_size);
    } else if ((type->flags & MAX_TABLE_SIZE_FLAG) && !t->has_maximum) {
        snprintf(reason,
                 sizeof(reason),
                 "has no maximum, but the module declares one of %u elements",
                 (unsigned) type->max_size);
    } else if ((type->flags & MAX_TABLE_SIZE_FLAG) && t->inst->max_size > type->max_size) {
        snprintf(reason,
                 sizeof(reason),
                 "has a maximum of %u elements, but the module declares one of %u",
                 (unsigned) t->inst->max_size,
                 (unsigned) type->max_size);
    } else {
        return true;
    }

    snprintf(msg, sizeof(msg), "WebAssembly.Instance(): Import #%s#%s %s", imp->module_name, imp->field_name, reason);
    tjs_throw_wasm_error(ctx, "LinkError", msg);
    return false;
}

/* Give the instance its tables: the imported ones, and new ones of the declared size. */
static bool tjs__wasm_init_tables(JSContext *ctx, TJSWasmModule *m, TJSWasmInstance *inst, JSValue imports) {
    WASMModule *module = (WASMModule *) m->module;
    uint32_t n = module->import_table_count + module->table_count;

    if (n == 0) {
        return true;
    }

    inst->tables = js_malloc(ctx, sizeof(*inst->tables) * n);
    if (!inst->tables) {
        return false;
    }

    for (uint32_t j = 0; j < n; j++) {
        JSValue obj;
        if (j < module->import_table_count) {
            obj = JS_GetPropertyUint32(ctx, imports, j);
            TJSWasmTable *t = NULL;
            if (!JS_IsUndefined(obj)) {
                t = tjs_wasm_table_get(ctx, obj);
                CHECK_NOT_NULL(t);
            }
            if (!tjs__wasm_check_table_import(ctx, m, j, t)) {
                JS_FreeValue(ctx, obj);
                return false;
            }
        } else {
            const WASMTableType *type = tjs__wasm_table_type(m, j);
            obj = tjs_new_wasm_table(ctx,
                                     type->elem_type,
                                     type->init_size,
                                     type->max_size,
                                     type->flags & MAX_TABLE_SIZE_FLAG);
            if (JS_IsException(obj)) {
                return false;
            }
        }
        inst->tables[inst->table_count++] = obj;
    }

    return true;
}

/* Give the functions of the instance a range of references. */
static bool tjs__wasm_register_instance(JSContext *ctx, TJSWasmModule *m, TJSWasmInstance *inst) {
    TJSWasmState *state = tjs__wasm_state(ctx);
    WASMModule *module = (WASMModule *) m->module;

    if (state->instance_count == state->instance_capacity) {
        uint32_t capacity = state->instance_capacity ? state->instance_capacity * 2 : 8;
        TJSWasmInstance **instances = tjs__realloc(state->instances, sizeof(*instances) * capacity);
        if (!instances) {
            JS_ThrowOutOfMemory(ctx);
            return false;
        }
        state->instances = instances;
        state->instance_capacity = capacity;
    }

    /* Not empty, so that no two ranges start at the same reference. */
    uint32_t count = module->import_function_count + module->function_count;
    if (count == 0) {
        count = 1;
    }

    /* After all the others, or else in the first gap. */
    uint32_t pos = state->instance_count;
    uint32_t base = 1;
    if (pos > 0) {
        base = state->instances[pos - 1]->func_ref_base + state->instances[pos - 1]->func_count;
    }
    if (count > NULL_REF - base) {
        base = 1;
        for (pos = 0; pos < state->instance_count; pos++) {
            if (count <= state->instances[pos]->func_ref_base - base) {
                break;
            }
            base = state->instances[pos]->func_ref_base + state->instances[pos]->func_count;
        }
        if (count > NULL_REF - base) {
            JS_ThrowRangeError(ctx, "WebAssembly.Instance(): too many functions");
            return false;
        }
    }

    memmove(&state->instances[pos + 1], &state->instances[pos], sizeof(inst) * (state->instance_count - pos));
    state->instances[pos] = inst;
    state->instance_count++;
    inst->func_ref_base = base;
    inst->func_count = count;
    return true;
}

/* What JS sees as this function from now on. */
static bool tjs__wasm_set_func_wrapper(JSContext *ctx, TJSWasmInstance *i, uint32_t idx, JSValue fn) {
    if (!i->func_wrappers) {
        i->func_wrappers = js_malloc(ctx, sizeof(*i->func_wrappers) * i->func_count);
        if (!i->func_wrappers) {
            return false;
        }
        for (uint32_t j = 0; j < i->func_count; j++) {
            i->func_wrappers[j] = JS_UNDEFINED;
        }
    }

    JSValue previous = i->func_wrappers[idx];
    i->func_wrappers[idx] = JS_DupValue(ctx, fn);
    JS_FreeValue(ctx, previous);
    return true;
}

/* An imported function that belongs to another instance is for JS what it was before. */
static bool tjs__wasm_init_func_wrappers(JSContext *ctx, TJSWasmInstance *inst, JSValue wrappers) {
    for (uint32_t j = 0; j < inst->import_func_count; j++) {
        JSValue fn = JS_GetPropertyUint32(ctx, wrappers, j);
        bool ok = !JS_IsException(fn) && (JS_IsUndefined(fn) || tjs__wasm_set_func_wrapper(ctx, inst, j, fn));
        JS_FreeValue(ctx, fn);
        if (!ok) {
            return false;
        }
    }
    return true;
}

/* Take the functions of an instance that could not be created out of its tables. No
 * code has run that could have copied them to another place. */
static void tjs__wasm_clear_tables(JSContext *ctx, TJSWasmInstance *inst) {
    for (uint32_t j = 0; j < inst->table_count; j++) {
        WASMTableInstance *table = tjs_wasm_table_get(ctx, inst->tables[j])->inst;
        if (table->elem_type != VALUE_TYPE_FUNCREF) {
            continue;
        }
        for (uint32_t k = 0; k < table->cur_size; k++) {
            if ((uint32_t) table->elems[k] - inst->func_ref_base < inst->func_count) {
                uint32_t ref = (uint32_t) table->elems[k];
                table->elems[k] = NULL_REF;
                tjs__wasm_release_ref(JS_GetRuntime(ctx), table->elem_type, ref, false);
            }
        }
    }
}

/* Call a function without parameters and results. */
static bool tjs__wasm_run(JSContext *ctx, TJSWasmInstance *i, wasm_function_inst_t func) {
    WASMModuleInstance *previous = tjs__wasm_enter(ctx, i);
    bool ok = wasm_runtime_call_wasm_a(i->exec_env, func, 0, NULL, 0, NULL);
    tjs__wasm_leave(ctx, i, previous);
    return ok;
}

/* Whether instantiating failed because an active segment doesn't fit. That is a trap, not a
 * link error, and only WAMR's message tells them apart. */
static bool tjs__wasm_is_segment_trap(const char *error) {
    return strcmp(error, "WASM module instantiate failed: out of bounds memory access") == 0 ||
           strcmp(error, "WASM module instantiate failed: out of bounds table access") == 0;
}

/*
 * buildInstance(module, funcs, globals, memory, tables, wasiOptions, wrappers, wasiNames)
 *
 * funcs has the JS function for each function import, by position.
 *
 * globals has an entry for each global import, by position:
 *  - a native Global of exactly the declared type: shared if it's mutable, copied if not;
 *  - a number or BigInt: the value of an immutable import of a numeric type;
 *  - undefined: JS has nothing for it, and WAMR fails to link it.
 *
 * memory is the native Memory to import, or undefined.
 *
 * tables has the native Table for each table import, by position, or undefined.
 *
 * wasiOptions is what tjs__wasi_options_init takes.
 *
 * wrappers has the function again for each function import that belongs to another
 * instance, by position.
 *
 * wasiNames has the name in getWasiFunctionNames() for each function import that is a function
 * of the WASI object with these options, by position. If the module declares another type for
 * it, the instance gets the JS function.
 */
static JSValue tjs__wasm_build_instance(JSContext *ctx, TJSWasmModule *m, const TJSWasiOptions *wasi, JSValue *argv) {
    JSValue obj = tjs_new_wasm_instance(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, obj);
    i->wasi_options = JS_DupValue(ctx, argv[5]);
    i->returns_on_exit = wasi->returns_on_exit;

    char error_buf[TJS__WASM_ERROR_BUF_SIZE];

    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    uint32_t stack_size = qrt->wasm_ctx.stack_size;

    if (!tjs__wasm_link_functions(ctx, m, i, argv[1], argv[7], wasi->is_given) ||
        !tjs__wasm_link_globals(ctx, m, i, argv[2]) || !tjs__wasm_init_memory(ctx, m, i, argv[3]) ||
        !tjs__wasm_init_tables(ctx, m, i, argv[4]) || !tjs__wasm_register_instance(ctx, m, i) ||
        !tjs__wasm_init_func_wrappers(ctx, i, argv[6])) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    /* WAMR takes all this from the module. It runs no code yet, which could
     * instantiate the module again: that is up to us, below. */
    WASMModule *module = (WASMModule *) m->module;
    for (uint32_t j = 0; j < i->import_func_count; j++) {
        module->import_functions[j].u.function.func_ptr_linked = i->func_imports[j].func_ptr_linked;
    }
    WASMMemory *memory_type = tjs__wasm_memory_type(m);
    if (memory_type) {
        memory_type->host_memory = &i->memory->inst;
    }
    for (uint32_t j = 0; j < i->table_count; j++) {
        tjs__wasm_table_type(m, j)->host_table = tjs_wasm_table_get(ctx, i->tables[j])->inst;
    }
    module->host_func_ref_base = i->func_ref_base;
    module->host_runs_start = true;
    tjs__wasi_options_set(m, wasi);

    /* An element segment can overwrite the last reference to a value or an instance. That is
     * freed afterwards, not while WAMR is at work. */
    tjs__wasm_state(ctx)->call_depth++;
    i->module_inst = wasm_runtime_instantiate(m->module, stack_size, 0, error_buf, sizeof(error_buf));
    tjs__wasm_end_call(ctx);

    tjs__wasi_options_set(m, &tjs__no_wasi_options);
    if (memory_type) {
        memory_type->host_memory = NULL;
    }
    for (uint32_t j = 0; j < i->table_count; j++) {
        tjs__wasm_table_type(m, j)->host_table = NULL;
    }
    if (!i->module_inst) {
        /* An element segment may have fitted, but not the next one. */
        tjs__wasm_clear_tables(ctx, i);
        JS_FreeValue(ctx, obj);
        return tjs_throw_wasm_error(ctx,
                                    tjs__wasm_is_segment_trap(error_buf) ? "RuntimeError" : "LinkError",
                                    error_buf);
    }

    i->module = m;
    m->ref_count++;

    /* The instance marks the values and functions that its globals start with, so it has to own
     * them before the garbage collector can run. */
    const uint32_t *ref;
    uint8_t type;
    for (uint32_t j = 0; (ref = tjs__wasm_next_ref_global(i, &j, &type));) {
        tjs__wasm_retain_ref(JS_GetRuntime(ctx), type, *ref);
    }

    for (uint32_t j = 0; j < i->import_func_count; j++) {
        ((WASMModuleInstance *) i->module_inst)->e->functions[j].u.func_import = &i->func_imports[j];
    }

    // Lets tjs__runtime_terminate stop an endless loop
    ((WASMModuleInstance *) i->module_inst)->e->host_interrupted = &qrt->terminating;

    // Lets the import trampoline find the instance
    wasm_runtime_set_custom_data(i->module_inst, i);

    // Create execution environment
    i->exec_env = wasm_runtime_create_exec_env(i->module_inst, stack_size);
    if (!i->exec_env) {
        tjs__wasm_clear_tables(ctx, i);
        JS_FreeValue(ctx, obj);
        return JS_ThrowOutOfMemory(ctx);
    }

#ifdef TJS__HAS_ASAN
    // ASAN moves local variables to a fake stack, which breaks WAMR's
    // native stack overflow check (it compares &local against the real
    // thread stack boundary — addresses in completely different regions).
    // Disable the check; OS guard pages still catch real overflows.
    wasm_runtime_set_native_stack_boundary(i->exec_env, (uint8_t *) 1);
#endif

    /* The instance has to be complete by now: the start function can call JS, which
     * can take its functions from a table and call them. They also have to work if
     * the start function fails, so the tables keep the instance alive. */
    WASMFunctionInstance *functions = ((WASMModuleInstance *) i->module_inst)->e->functions;
    uint32_t start = module->start_function; /* WAMR leaves e->start_function NULL for an import */
    if (start != UINT32_MAX && !tjs__wasm_run(ctx, i, &functions[start])) {
        JSValue err = tjs__wasm_throw(ctx, i, "start function failed");
        JS_FreeValue(ctx, obj);
        return err;
    }

    return obj;
}

static JSValue tjs_wasm_buildinstance(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    TJSWasiOptions wasi;
    if (!tjs__wasi_options_init(ctx, argv[5], &wasi)) {
        return JS_EXCEPTION;
    }

    JSValue obj = tjs__wasm_build_instance(ctx, m, &wasi, argv);
    tjs__wasi_options_free(ctx, &wasi);
    return obj;
}

/* Get the bytes of an ArrayBuffer or a typed array, valid until JS runs again. A buffer
 * that is detached or too short for its view has none, which isn't an error: it's then
 * up to the caller to reject 0 bytes, as for an empty buffer. Returns -1 with an
 * exception pending for anything else. As in Node.js, that includes DataViews and
 * SharedArrayBuffers, but not typed arrays of shared memory. */
static int tjs__wasm_get_bytes(JSContext *ctx, JSValue val, const uint8_t **data, size_t *len) {
    bool is_view = JS_GetTypedArrayType(val) >= 0;
    if (!is_view && !JS_IsArrayBuffer(val)) {
        JS_ThrowTypeError(ctx, "the bytes of a module must be an ArrayBuffer or a typed array");
        return -1;
    }

    size_t offset = 0;
    size_t view_len = 0;
    size_t size = 0;

    JSValue abuf = is_view ? JS_GetTypedArrayBuffer(ctx, val, &offset, &view_len, NULL) : JS_DupValue(ctx, val);
    const uint8_t *buf = JS_IsException(abuf) ? NULL : JS_GetArrayBuffer(ctx, &size, abuf);
    JS_FreeValue(ctx, abuf);

    if (JS_HasException(ctx)) {
        JS_FreeValue(ctx, JS_GetException(ctx));
    }

    /* An empty buffer may have no memory either. */
    *data = buf ? buf + offset : NULL;
    *len = is_view ? view_len : size;
    return 0;
}

/* Takes over the reference to `bytes`, the memory of a SharedArrayBuffer. */
static JSValue tjs__wasm_load_module(JSContext *ctx, uint8_t *bytes, size_t size) {
    JSValue obj = tjs_new_wasm_module(ctx);
    if (JS_IsException(obj)) {
        tjs__sab_free(NULL, bytes);
        return obj;
    }

    TJSWasmModule *m = tjs_wasm_module_get(ctx, obj);
    m->data.bytes = bytes;
    m->data.size = size;

    char error_buf[TJS__WASM_ERROR_BUF_SIZE];
    LoadArgs load_args = { 0 };
    /* What the imports are is up to each instance. */
    load_args.no_resolve = true;
    m->module = wasm_runtime_load_ex(m->data.bytes, (uint32_t) size, &load_args, error_buf, sizeof(error_buf));
    if (!m->module) {
        JS_FreeValue(ctx, obj);
        return tjs_throw_wasm_error(ctx, "CompileError", error_buf);
    }

    return obj;
}

static JSValue tjs_wasm_parsemodule(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const uint8_t *buf;
    size_t size;
    if (tjs__wasm_get_bytes(ctx, argv[0], &buf, &size)) {
        return JS_EXCEPTION;
    }

    if (size == 0) {
        return tjs_throw_wasm_error(ctx, "CompileError", "BufferSource argument is empty");
    }

    uint8_t *bytes = tjs__sab_alloc(NULL, size);
    if (!bytes) {
        return JS_ThrowOutOfMemory(ctx);
    }
    memcpy(bytes, buf, size);
    return tjs__wasm_load_module(ctx, bytes, size);
}

/* getModuleSource(module): a SharedArrayBuffer for copyModule(), maybe in another thread. JS code
 * of a program must not get it. */
static JSValue tjs_wasm_getmodulesource(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    /* Adds a reference to the bytes itself. */
    return JS_NewArrayBuffer(ctx, m->data.bytes, m->data.size, 0, NULL, NULL, true);
}

/* copyModule(source) */
static JSValue tjs_wasm_copymodule(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    size_t size;
    uint8_t *bytes = JS_GetArrayBuffer(ctx, &size, argv[0]);
    if (!bytes) {
        return JS_EXCEPTION;
    }

    tjs__sab_dup(NULL, bytes);
    return tjs__wasm_load_module(ctx, bytes, size);
}

/* newMemory(initial, maximum): maximum is undefined if the Memory has none. */
static JSValue tjs_wasm_newmemory(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    uint32_t initial;
    if (JS_ToUint32(ctx, &initial, argv[0])) {
        return JS_EXCEPTION;
    }

    uint32_t maximum = DEFAULT_MAX_PAGES;
    bool has_maximum = !JS_IsUndefined(argv[1]);
    if (has_maximum && JS_ToUint32(ctx, &maximum, argv[1])) {
        return JS_EXCEPTION;
    }

    CHECK_LE(initial, maximum);
    CHECK_LE(maximum, DEFAULT_MAX_PAGES);

    return tjs_new_wasm_memory(ctx, initial, maximum, has_maximum);
}

/* getInstanceMemory(instance): the native Memory that the instance uses. */
static JSValue tjs_wasm_getinstancememory(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    return JS_DupValue(ctx, i->memory_obj);
}

/* Called when the ArrayBuffer is detached or finalized. */
static void *tjs__wasm_memory_buffer_free(JSRuntime *rt, void *opaque, void *ptr, size_t size) {
    /* Nothing resizes it: it isn't resizable, and transfer() refuses it. */
    CHECK_EQ(size, 0);
    tjs__wasm_memory_unref(rt, opaque);
    return NULL;
}

static JSValue tjs_wasm_getmemorybuffer(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmMemory *mem = tjs_wasm_memory_get(ctx, argv[0]);
    if (!mem) {
        return JS_EXCEPTION;
    }

    /* WebAssembly.Memory.prototype.buffer must return the same object across
     * calls until a successful grow. */
    if (!JS_IsUndefined(mem->buffer)) {
        CHECK(!tjs__wasm_memory_changed(mem));
        return JS_DupValue(ctx, mem->buffer);
    }

    uint8_t *data = mem->inst.memory_data;
    size_t size = tjs__wasm_memory_size(mem);
    JSValue buffer = JS_NewArrayBuffer(ctx, data, size, 0, tjs__wasm_memory_buffer_free, mem, false);
    if (JS_IsException(buffer)) {
        return buffer;
    }
    /* Without an address (a maximum of 0 pages) QuickJS allocates a placeholder,
     * and frees that instead of calling us. */
    if (data) {
        mem->ref_count++;
    }
    /* A copy of the address in another ArrayBuffer would escape
     * tjs__wasm_drop_memory_buffer. */
    CHECK_EQ(JS_SetUndetachableArrayBuffer(buffer), 0);

    mem->buffer = JS_DupValue(ctx, buffer);
    mem->buffer_size = size;

    return buffer;
}

static JSValue tjs_wasm_growmemory(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmMemory *mem = tjs_wasm_memory_get(ctx, argv[0]);
    if (!mem) {
        return JS_EXCEPTION;
    }

    uint32_t delta;
    if (JS_ToUint32(ctx, &delta, argv[1])) {
        return JS_EXCEPTION;
    }

    uint32_t old_pages = mem->inst.cur_page_count;

    if (delta > mem->maximum - old_pages) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Memory.grow(): Maximum memory size exceeded");
    }

    if (!wasm_memory_enlarge(&mem->inst, delta)) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Memory.grow(): Unable to grow the memory");
    }

    /* Per the JS API spec, a successful grow (including delta == 0) detaches
     * the existing buffer. */
    tjs__wasm_drop_memory_buffer(ctx, mem);

    return JS_NewUint32(ctx, old_pages);
}

/* Index of an export among the functions, tables or globals of the module, where the
 * imported ones come first. */
static bool tjs__wasm_get_export_index(JSContext *ctx,
                                       TJSWasmInstance *i,
                                       uint8_t kind,
                                       JSValue js_name,
                                       uint32_t *p_idx) {
    const char *name = JS_ToCString(ctx, js_name);
    if (!name) {
        return false;
    }

    WASMModule *module = (WASMModule *) i->module->module;
    bool found = false;
    for (uint32_t j = 0; !found && j < module->export_count; j++) {
        WASMExport *exp = &module->exports[j];
        if (exp->kind == kind && strcmp(exp->name, name) == 0) {
            *p_idx = exp->index;
            found = true;
        }
    }
    JS_FreeCString(ctx, name);

    if (!found) {
        tjs_throw_wasm_error(ctx, "RuntimeError", "export not found");
    }
    return found;
}

/* getInstanceGlobal(instance, name): a global that the instance exports and defines itself. */
static JSValue tjs_wasm_getinstanceglobal(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_get_export_index(ctx, i, EXPORT_KIND_GLOBAL, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    JSValue obj = tjs_new_wasm_global(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSWasmGlobal *g = tjs_wasm_global_get(ctx, obj);
    g->module_inst = (WASMModuleInstance *) i->module_inst;
    g->global = &g->module_inst->e->globals[idx];
    g->instance = JS_DupValue(ctx, argv[0]);
    /* The storage of one that it shares belongs to somebody else. */
    CHECK_NULL(g->global->import_global_inst);

    return obj;
}

/* getFuncIndex(instance, name): the index of an exported function. */
static JSValue tjs_wasm_getfuncindex(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_get_export_index(ctx, i, EXPORT_KIND_FUNC, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    return JS_NewUint32(ctx, idx);
}

static bool tjs__wasm_to_func_index(JSContext *ctx, TJSWasmInstance *i, JSValue js_idx, uint32_t *p_idx) {
    if (JS_ToUint32(ctx, p_idx, js_idx)) {
        return false;
    }
    if (*p_idx >= ((WASMModuleInstance *) i->module_inst)->e->function_count) {
        tjs_throw_wasm_error(ctx, "RuntimeError", "function index out of bounds");
        return false;
    }
    return true;
}

/* getFuncWrapper(instance, index): what JS sees as this function, or undefined if it
 * hasn't seen it yet. */
static JSValue tjs_wasm_getfuncwrapper(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_to_func_index(ctx, i, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    return i->func_wrappers ? JS_DupValue(ctx, i->func_wrappers[idx]) : JS_UNDEFINED;
}

/* The length and the name that the JS-API requires, whatever JS made the function from. */
static bool tjs__wasm_describe_func(JSContext *ctx, TJSWasmInstance *i, uint32_t idx, JSValue fn) {
    const WASMFuncType *type = tjs__wasm_func_type(&((WASMModuleInstance *) i->module_inst)->e->functions[idx]);
    JSValue length = JS_NewUint32(ctx, type->param_count);
    if (JS_DefinePropertyValueStr(ctx, fn, "length", length, JS_PROP_CONFIGURABLE) < 0) {
        return false;
    }

    JSValue name = JS_ToString(ctx, JS_NewUint32(ctx, idx));
    return !JS_IsException(name) && JS_DefinePropertyValueStr(ctx, fn, "name", name, JS_PROP_CONFIGURABLE) >= 0;
}

/* setFuncWrapper(instance, index, fn): what JS sees as this function from now on. */
static JSValue tjs_wasm_setfuncwrapper(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_to_func_index(ctx, i, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    if (!tjs__wasm_describe_func(ctx, i, idx, argv[2]) || !tjs__wasm_set_func_wrapper(ctx, i, idx, argv[2])) {
        return JS_EXCEPTION;
    }

    return JS_UNDEFINED;
}

/* The positions of the funcrefs in a list of types. */
static JSValue tjs__wasm_funcref_positions(JSContext *ctx, const uint8_t *types, uint32_t count) {
    JSValue positions = JS_NewArray(ctx);
    if (JS_IsException(positions)) {
        return positions;
    }
    uint32_t n = 0;
    for (uint32_t j = 0; j < count; j++) {
        if (types[j] == VALUE_TYPE_FUNCREF) {
            JS_DefinePropertyValueUint32(ctx, positions, n++, JS_NewUint32(ctx, j), JS_PROP_C_W_E);
        }
    }
    return positions;
}

/* getFuncrefPositions(instance, index): which of the { params, results } of a function are
 * funcrefs, and its resultCount: one result isn't in an array. Undefined if none is. */
static JSValue tjs_wasm_getfuncrefpositions(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_to_func_index(ctx, i, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    const WASMFuncType *type = tjs__wasm_func_type(&((WASMModuleInstance *) i->module_inst)->e->functions[idx]);
    if (!tjs__wasm_has_type(type, VALUE_TYPE_FUNCREF)) {
        return JS_UNDEFINED;
    }

    JSValue obj = JS_NewObject(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }
    JSValue params = tjs__wasm_funcref_positions(ctx, type->types, type->param_count);
    JSValue results = tjs__wasm_funcref_positions(ctx, type->types + type->param_count, type->result_count);
    JS_DefinePropertyValueStr(ctx, obj, "params", params, JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, obj, "results", results, JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, obj, "resultCount", JS_NewUint32(ctx, type->result_count), JS_PROP_C_W_E);
    return obj;
}

/* matchesFuncImport(module, importIndex, instance, index): whether a function has the type
 * that the module declares for this one of its function imports. */
static JSValue tjs_wasm_matchesfuncimport(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    /* JS counts the imports with Module.imports(), which a program can replace. */
    uint32_t import_idx;
    if (JS_ToUint32(ctx, &import_idx, argv[1])) {
        return JS_EXCEPTION;
    }
    const WASMModule *module = (const WASMModule *) m->module;
    if (import_idx >= module->import_function_count) {
        return JS_FALSE;
    }

    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[2]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_to_func_index(ctx, i, argv[3], &idx)) {
        return JS_EXCEPTION;
    }

    const WASMFuncType *declared = module->import_functions[import_idx].u.function.func_type;
    const WASMFuncType *actual = tjs__wasm_func_type(&((WASMModuleInstance *) i->module_inst)->e->functions[idx]);
    return JS_NewBool(ctx, wasm_type_equal(declared, actual, NULL, 0));
}

/* What a funcref is for the JS layer: null, the function that it sees, or, if it hasn't
 * seen it yet, [instance, index]: it then makes one and calls setFuncWrapper. */
static JSValue tjs__wasm_funcref_to_js(JSContext *ctx, uint32_t ref) {
    if (ref == NULL_REF) {
        return JS_NULL;
    }

    /* Whoever has a reference keeps the instance alive, and every reference that a
     * module can get has been converted: 0 would be one that wasn't. */
    TJSWasmInstance *i = tjs__wasm_find_instance(tjs__wasm_state(ctx), ref);
    CHECK_NOT_NULL(i);

    uint32_t idx = ref - i->func_ref_base;
    if (i->func_wrappers && !JS_IsUndefined(i->func_wrappers[idx])) {
        return JS_DupValue(ctx, i->func_wrappers[idx]);
    }

    JSValue arr = JS_NewArray(ctx);
    if (JS_IsException(arr)) {
        return arr;
    }
    JS_DefinePropertyValueUint32(ctx, arr, 0, JS_DupValue(ctx, i->obj), JS_PROP_C_W_E);
    JS_DefinePropertyValueUint32(ctx, arr, 1, JS_NewUint32(ctx, idx), JS_PROP_C_W_E);
    return arr;
}

/* The other way round, for a funcref that JS gives us. js_instance is null for a null reference.
 * The caller has it until it calls tjs__funcref_unhold. */
static bool tjs__funcref_hold(JSContext *ctx, JSValue js_instance, JSValue js_idx, uint32_t *p_ref) {
    if (JS_IsNull(js_instance)) {
        *p_ref = NULL_REF;
        return true;
    }

    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, js_instance);
    if (!i) {
        return false;
    }

    uint32_t idx;
    if (!tjs__wasm_to_func_index(ctx, i, js_idx, &idx)) {
        return false;
    }

    JS_DupValue(ctx, i->obj);
    *p_ref = i->func_ref_base + idx;
    return true;
}

/* Unlike an externref, a call further out can have the same one. Then it doesn't need ours: something
 * else keeps the function alive for it. */
static void tjs__funcref_unhold(JSContext *ctx, uint32_t ref) {
    TJSWasmInstance *i = tjs__wasm_find_instance(tjs__wasm_state(ctx), ref);
    if (i) {
        JS_FreeValue(ctx, i->obj);
    }
}

static JSValue tjs_wasm_getglobal(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmGlobal *g = tjs_wasm_global_get(ctx, argv[0]);
    if (!g) {
        return JS_EXCEPTION;
    }

    const void *data = tjs__wasm_global_data(g);

    switch (g->global->type) {
        case VALUE_TYPE_EXTERNREF: {
            uint32_t idx = *(const uint32_t *) data;
            return tjs__externref_value(ctx, idx);
        }
        case VALUE_TYPE_FUNCREF: {
            uint32_t ref = *(const uint32_t *) data;
            return tjs__wasm_funcref_to_js(ctx, ref);
        }
        case VALUE_TYPE_V128:
            return JS_ThrowTypeError(ctx, "JS cannot read the value of a v128 global");
        default: {
            wasm_val_t val = { .kind = tjs__wasm_value_type(g->global->type)->kind };
            memcpy(&val.of, data, wasm_value_type_size(g->global->type));
            return tjs__wasm_val_to_js(ctx, &val);
        }
    }
}

/* Convert a JS value and store it in a native Global. For a funcref, `value` and `index` are
 * the arguments of tjs__funcref_hold. */
static bool tjs__wasm_store_global(JSContext *ctx, JSValue obj, JSValue value, JSValue index) {
    TJSWasmGlobal *g = tjs_wasm_global_get(ctx, obj);
    void *data = tjs__wasm_global_data(g);

    switch (g->global->type) {
        case VALUE_TYPE_EXTERNREF: {
            uint32_t ref;
            if (!tjs__externref_hold(ctx, value, &ref)) {
                return false;
            }
            tjs__wasm_store_ref(JS_GetRuntime(ctx), VALUE_TYPE_EXTERNREF, data, ref);
            tjs__externref_unhold(ctx, ref);
            return true;
        }
        case VALUE_TYPE_FUNCREF: {
            uint32_t ref;
            if (!tjs__funcref_hold(ctx, value, index, &ref)) {
                return false;
            }
            tjs__wasm_store_ref(JS_GetRuntime(ctx), VALUE_TYPE_FUNCREF, data, ref);
            tjs__funcref_unhold(ctx, ref);
            return true;
        }
        case VALUE_TYPE_V128:
            JS_ThrowTypeError(ctx, "unsupported global type");
            return false;
        default: {
            wasm_val_t val;
            if (!tjs__js_to_wasm_val(ctx, value, tjs__wasm_value_type(g->global->type)->kind, &val)) {
                return false;
            }
            memcpy(data, &val.of, wasm_value_type_size(g->global->type));
            return true;
        }
    }
}

/* newGlobal(type, mutable, value, index): the storage of a Global that JS created. */
static JSValue tjs_wasm_newglobal(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *name = JS_ToCString(ctx, argv[0]);
    if (!name) {
        return JS_EXCEPTION;
    }
    const TJSWasmValueType *type = NULL;
    for (size_t j = 0; j < countof(tjs__wasm_value_types); j++) {
        if (strcmp(tjs__wasm_value_types[j].name, name) == 0) {
            type = &tjs__wasm_value_types[j];
            break;
        }
    }
    JS_FreeCString(ctx, name);
    CHECK_NOT_NULL(type);

    JSValue obj = tjs_new_wasm_global(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSWasmGlobal *g = tjs_wasm_global_get(ctx, obj);
    g->host = js_mallocz(ctx, sizeof(*g->host));
    if (!g->host) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }
    g->host->global.type = type->type;
    if (tjs__wasm_is_ref_type(type->type)) {
        g->host->value.ref_index = NULL_REF;
    }
    g->host->global.is_mutable = JS_ToBool(ctx, argv[1]);
    g->host->module_inst.global_data = (uint8_t *) &g->host->value;
    g->module_inst = &g->host->module_inst;
    g->global = &g->host->global;

    if (!tjs__wasm_store_global(ctx, obj, argv[2], argv[3])) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    return obj;
}

/* setGlobal(global, value, index) */
static JSValue tjs_wasm_setglobal(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmGlobal *g = tjs_wasm_global_get(ctx, argv[0]);
    if (!g) {
        return JS_EXCEPTION;
    }

    if (!g->global->is_mutable) {
        return JS_ThrowTypeError(ctx, "cannot set an immutable global");
    }

    return tjs__wasm_store_global(ctx, argv[0], argv[1], argv[2]) ? JS_UNDEFINED : JS_EXCEPTION;
}

static JSValue tjs__wasm_new_global_type(JSContext *ctx, uint8_t type, bool is_mutable) {
    JSValue obj = JS_NewObject(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }
    JS_DefinePropertyValueStr(ctx, obj, "type", JS_NewString(ctx, tjs__wasm_value_type(type)->name), JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, obj, "mutable", JS_NewBool(ctx, is_mutable), JS_PROP_C_W_E);
    return obj;
}

/* getGlobalImportTypes(module): the { type, mutable } of each global import, in order. */
static JSValue tjs_wasm_getglobalimporttypes(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmModule *m = tjs_wasm_module_get(ctx, argv[0]);
    if (!m) {
        return JS_EXCEPTION;
    }

    JSValue types = JS_NewArray(ctx);
    if (JS_IsException(types)) {
        return types;
    }

    WASMModule *module = (WASMModule *) m->module;
    for (uint32_t j = 0; j < module->import_global_count; j++) {
        WASMGlobalType *type = &module->import_globals[j].u.global.type;
        JSValue item = tjs__wasm_new_global_type(ctx, type->val_type, type->is_mutable);
        if (JS_IsException(item)) {
            JS_FreeValue(ctx, types);
            return item;
        }
        JS_DefinePropertyValueUint32(ctx, types, j, item, JS_PROP_C_W_E);
    }

    return types;
}

/* getGlobalInfo(instance, name): the { type, mutable } of an exported global, and as
 * importIndex which of the global imports it is, unless the instance defines it itself. */
static JSValue tjs_wasm_getglobalinfo(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_get_export_index(ctx, i, EXPORT_KIND_GLOBAL, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    WASMGlobalInstance *global = &((WASMModuleInstance *) i->module_inst)->e->globals[idx];
    JSValue obj = tjs__wasm_new_global_type(ctx, global->type, global->is_mutable);
    if (!JS_IsException(obj) && idx < i->import_global_count) {
        JS_DefinePropertyValueStr(ctx, obj, "importIndex", JS_NewUint32(ctx, idx), JS_PROP_C_W_E);
    }

    return obj;
}

/* newTable(element, size, maximum): a table of null references. maximum is undefined if
 * the Table has none. */
static JSValue tjs_wasm_newtable(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *element = JS_ToCString(ctx, argv[0]);
    if (!element) {
        return JS_EXCEPTION;
    }
    uint8_t elem_type = strcmp(element, "externref") == 0 ? VALUE_TYPE_EXTERNREF : VALUE_TYPE_FUNCREF;
    JS_FreeCString(ctx, element);

    uint32_t size;
    if (JS_ToUint32(ctx, &size, argv[1])) {
        return JS_EXCEPTION;
    }

    uint32_t maximum = WASM_TABLE_MAX_SIZE;
    bool has_maximum = !JS_IsUndefined(argv[2]);
    if (has_maximum && JS_ToUint32(ctx, &maximum, argv[2])) {
        return JS_EXCEPTION;
    }

    return tjs_new_wasm_table(ctx, elem_type, size, maximum, has_maximum);
}

/* getTableInfo(instance, name): the { element, index } of an exported table. */
static JSValue tjs_wasm_gettableinfo(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (!tjs__wasm_get_export_index(ctx, i, EXPORT_KIND_TABLE, argv[1], &idx)) {
        return JS_EXCEPTION;
    }

    JSValue obj = JS_NewObject(ctx);
    if (JS_IsException(obj)) {
        return obj;
    }
    const char *element = tjs__wasm_value_type(tjs__wasm_table_type(i->module, idx)->elem_type)->name;
    JS_DefinePropertyValueStr(ctx, obj, "element", JS_NewString(ctx, element), JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, obj, "index", JS_NewUint32(ctx, idx), JS_PROP_C_W_E);

    return obj;
}

/* getInstanceTable(instance, index): a native Table that the instance uses. */
static JSValue tjs_wasm_getinstancetable(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t idx;
    if (JS_ToUint32(ctx, &idx, argv[1])) {
        return JS_EXCEPTION;
    }
    CHECK_LT(idx, i->table_count);

    return JS_DupValue(ctx, i->tables[idx]);
}

static JSValue tjs_wasm_tablesize(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmTable *t = tjs_wasm_table_get(ctx, argv[0]);
    if (!t) {
        return JS_EXCEPTION;
    }

    return JS_NewUint32(ctx, t->inst->cur_size);
}

static JSValue tjs_wasm_tableget(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmTable *t = tjs_wasm_table_get(ctx, argv[0]);
    if (!t) {
        return JS_EXCEPTION;
    }

    uint32_t index;
    if (JS_ToUint32(ctx, &index, argv[1])) {
        return JS_EXCEPTION;
    }

    if (index >= t->inst->cur_size) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Table.get(): table index out of bounds");
    }

    uint32_t ref = (uint32_t) t->inst->elems[index];
    return t->inst->elem_type == VALUE_TYPE_EXTERNREF ? tjs__externref_value(ctx, ref)
                                                      : tjs__wasm_funcref_to_js(ctx, ref);
}

/* What tableFill and tableGrow store: a JS value, or for a table of funcref the arguments
 * of tjs__funcref_hold. */
static bool tjs__wasm_table_elem_from_js(JSContext *ctx, JSValue table, JSValue value, JSValue index, uint32_t *p_ref) {
    TJSWasmTable *t = tjs_wasm_table_get(ctx, table);
    if (t->inst->elem_type == VALUE_TYPE_FUNCREF) {
        return tjs__funcref_hold(ctx, value, index, p_ref);
    }
    return tjs__externref_hold(ctx, value, p_ref);
}

/* Store it in these elements, which have been released, and give up what
 * tjs__wasm_table_elem_from_js has returned. */
static void tjs__wasm_fill_table(JSContext *ctx, WASMTableInstance *inst, uint32_t start, uint32_t end, uint32_t ref) {
    for (uint32_t j = start; j < end; j++) {
        inst->elems[j] = ref;
    }
    tjs__wasm_retain_elems(inst, start, end - start);
    if (inst->elem_type == VALUE_TYPE_EXTERNREF) {
        tjs__externref_unhold(ctx, ref);
    } else {
        tjs__funcref_unhold(ctx, ref);
    }
}

/* tableFill(table, start, end, value, index) */
static JSValue tjs_wasm_tablefill(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmTable *t = tjs_wasm_table_get(ctx, argv[0]);
    if (!t) {
        return JS_EXCEPTION;
    }

    uint32_t start, end;
    if (JS_ToUint32(ctx, &start, argv[1]) || JS_ToUint32(ctx, &end, argv[2])) {
        return JS_EXCEPTION;
    }

    if (end > t->inst->cur_size) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Table.set(): table index out of bounds");
    }

    uint32_t ref;
    if (!tjs__wasm_table_elem_from_js(ctx, argv[0], argv[3], argv[4], &ref)) {
        return JS_EXCEPTION;
    }
    /* As a call, so that nothing is freed while the elements still have the old references. */
    tjs__wasm_state(ctx)->call_depth++;
    tjs__wasm_release_elems(t->inst, start, end - start);
    tjs__wasm_fill_table(ctx, t->inst, start, end, ref);
    tjs__wasm_end_call(ctx);

    return JS_UNDEFINED;
}

/* tableGrow(table, delta, value, index): returns the old size. */
static JSValue tjs_wasm_tablegrow(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmTable *t = tjs_wasm_table_get(ctx, argv[0]);
    if (!t) {
        return JS_EXCEPTION;
    }

    uint32_t delta;
    if (JS_ToUint32(ctx, &delta, argv[1])) {
        return JS_EXCEPTION;
    }

    uint32_t old_size = t->inst->cur_size;

    if (delta > t->inst->max_size - old_size) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Table.grow(): Maximum table size exceeded");
    }

    if (!tjs__wasm_reserve_table(t, old_size + delta)) {
        return JS_ThrowRangeError(ctx, "WebAssembly.Table.grow(): Unable to grow the table");
    }

    uint32_t ref;
    if (!tjs__wasm_table_elem_from_js(ctx, argv[0], argv[2], argv[3], &ref)) {
        return JS_EXCEPTION;
    }
    tjs__wasm_fill_table(ctx, t->inst, old_size, old_size + delta, ref);
    t->inst->cur_size = old_size + delta;

    return JS_NewUint32(ctx, old_size);
}

/* Call a WASM function by index (for funcref table entries) */
static JSValue tjs_wasm_callfuncbyindex(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    uint32_t func_idx;
    if (!tjs__wasm_to_func_index(ctx, i, argv[1], &func_idx)) {
        return JS_EXCEPTION;
    }

    WASMModuleInstance *module_inst = (WASMModuleInstance *) i->module_inst;
    wasm_function_inst_t func = (wasm_function_inst_t) &module_inst->e->functions[func_idx];

    return tjs__call_wasm_func_inst(ctx, i, func, argc - 2, argv + 2);
}

/* No WASI function has more. */
#define TJS__WASI_MAX_PARAMS 16

/* A call of a WASI function in the form that WAMR takes. */
typedef struct {
    union {
        WASMFuncType type;
        uint8_t storage[sizeof(WASMFuncType) + TJS__WASI_MAX_PARAMS];
    } u;
    uint32_t cells[2 * TJS__WASI_MAX_PARAMS];
} TJSWasiCall;

/* Convert the arguments of a call to the types in the signature of the function, such as
 * "(i*~I)i". Returns false if one of them has another type or their number is different. Runs no
 * JS code. */
static bool tjs__wasi_call_init(JSContext *ctx, const char *signature, int argc, JSValue *argv, TJSWasiCall *call) {
    WASMFuncType *type = &call->u.type;
    uint32_t *cell = call->cells;
    const char *p = signature + 1;

    memset(call, 0, sizeof(*call));
    for (; *p != ')'; p++) {
        CHECK(type->param_count < TJS__WASI_MAX_PARAMS);
        if (type->param_count == argc) {
            return false;
        }
        JSValue arg = argv[type->param_count];
        if (*p == 'I') {
            int64_t i64;
            if (!JS_IsBigInt(arg) || JS_ToBigInt64(ctx, &i64, arg)) {
                return false;
            }
            PUT_I64_TO_ADDR(cell, i64);
            cell += 2;
            type->types[type->param_count++] = VALUE_TYPE_I64;
        } else {
            double f64;
            /* An i32 from a module is negative from 2 ** 31 on. */
            if (!JS_IsNumber(arg) || JS_ToFloat64(ctx, &f64, arg) || !(f64 >= INT32_MIN && f64 <= UINT32_MAX) ||
                f64 != (double) (int64_t) f64) {
                return false;
            }
            *cell++ = (uint32_t) (int64_t) f64;
            type->types[type->param_count++] = VALUE_TYPE_I32;
        }
    }
    type->param_cell_num = cell - call->cells;
    if (p[1] != '\0') {
        type->types[type->param_count] = VALUE_TYPE_I32;
        type->result_count = type->ret_cell_num = 1;
    }
    return type->param_count == argc;
}

/* callWasiFunction(instance, index, ...args): call a function of getWasiFunctionNames() as if
 * code of the instance did, so with its memory and its WASI options. As in Node.js, the result
 * is EINVAL for arguments of other types, and the instance only matters after that. */
static JSValue tjs_wasm_callwasifunction(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    NativeSymbol *symbols;
    uint32_t n = get_libc_wasi_export_apis(&symbols);
    uint32_t idx;
    if (JS_ToUint32(ctx, &idx, argv[1])) {
        return JS_EXCEPTION;
    }
    CHECK(idx < n);
    const NativeSymbol *symbol = &symbols[idx];

    TJSWasiCall call;
    if (!tjs__wasi_call_init(ctx, symbol->signature, argc - 2, argv + 2, &call)) {
        return JS_NewInt32(ctx, __WASI_EINVAL);
    }

    if (JS_IsUndefined(argv[0])) {
        return JS_ThrowPlainError(ctx, "wasi.start() or wasi.initialize() has not been called");
    }
    TJSWasmInstance *i = tjs_wasm_instance_get(ctx, argv[0]);
    if (!i) {
        return JS_EXCEPTION;
    }

    WASMModuleInstance *previous = tjs__wasm_enter(ctx, i);
    uint32_t result[2] = { 0 };
    wasm_exec_env_set_thread_info(i->exec_env);
    bool ok = wasm_runtime_detect_native_stack_overflow(i->exec_env) &&
              wasm_runtime_invoke_native(i->exec_env,
                                         tjs__wasi_native(symbol->symbol, symbol->func_ptr),
                                         &call.u.type,
                                         symbol->signature,
                                         symbol->attachment,
                                         call.cells,
                                         call.u.type.param_cell_num,
                                         result);
    tjs__wasm_leave(ctx, i, previous);

    if (!ok) {
        return tjs__wasm_throw(ctx, i, "call failed");
    }
    return call.u.type.result_count == 0 ? JS_UNDEFINED : JS_NewUint32(ctx, result[0]);
}

/* getWasiFunctionNames(): what buildInstance can link. */
static JSValue tjs_wasm_getwasifunctionnames(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    NativeSymbol *symbols;
    uint32_t n = get_libc_wasi_export_apis(&symbols);

    JSValue names = JS_NewArray(ctx);
    if (JS_IsException(names)) {
        return names;
    }
    for (uint32_t j = 0; j < n; j++) {
        JSValue name = JS_NewString(ctx, symbols[j].symbol);
        if (JS_IsException(name) || JS_DefinePropertyValueUint32(ctx, names, j, name, JS_PROP_C_W_E) < 0) {
            JS_FreeValue(ctx, names);
            return JS_EXCEPTION;
        }
    }

    return names;
}

static JSValue tjs_wasm_validate(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const uint8_t *buf;
    size_t buf_len;
    if (tjs__wasm_get_bytes(ctx, argv[0], &buf, &buf_len)) {
        return JS_EXCEPTION;
    }

    if (buf_len == 0) {
        return JS_FALSE;
    }

    char error_buf[TJS__WASM_ERROR_BUF_SIZE];

    /* The loader may modify the buffer in place, so validate a copy of the user's bytes.
     * WAMR doesn't take ownership of it: the module may point into it while loaded,
     * so it's freed only after the unload. */
    uint8_t *copy = wasm_runtime_malloc(buf_len);
    if (!copy) {
        return JS_FALSE;
    }
    memcpy(copy, buf, buf_len);

    /* Unresolved imports don't fail a load. */
    LoadArgs load_args = { 0 };
    load_args.no_resolve = true;
    wasm_module_t module = wasm_runtime_load_ex(copy, (uint32_t) buf_len, &load_args, error_buf, sizeof(error_buf));
    bool valid = module != NULL;
    if (valid) {
        wasm_runtime_unload(module);
    }

    wasm_runtime_free(copy);
    return JS_NewBool(ctx, valid);
}

/* setFuncrefFuncs(toJS, fromJS): how to get a function for what tjs__wasm_funcref_to_js returns, and
 * what tjs__funcref_hold_entry takes for a JS value, or undefined. For imported functions. */
static JSValue tjs_wasm_setfuncreffuncs(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    CHECK(JS_IsUndefined(qrt->builtins.wasm_funcref_to_js_func));
    qrt->builtins.wasm_funcref_to_js_func = JS_DupValue(ctx, argv[0]);
    qrt->builtins.wasm_funcref_from_js_func = JS_DupValue(ctx, argv[1]);

    return JS_UNDEFINED;
}

static const JSCFunctionListEntry tjs_wasm_funcs[] = {
    TJS_CFUNC_DEF("buildInstance", 8, tjs_wasm_buildinstance),
    TJS_CFUNC_DEF("callFuncByIndex", 3, tjs_wasm_callfuncbyindex),
    TJS_CFUNC_DEF("callWasiFunction", 2, tjs_wasm_callwasifunction),
    TJS_CFUNC_DEF("copyModule", 1, tjs_wasm_copymodule),
    TJS_CFUNC_DEF("getFuncIndex", 2, tjs_wasm_getfuncindex),
    TJS_CFUNC_DEF("getFuncWrapper", 2, tjs_wasm_getfuncwrapper),
    TJS_CFUNC_DEF("getFuncrefPositions", 2, tjs_wasm_getfuncrefpositions),
    TJS_CFUNC_DEF("getGlobal", 1, tjs_wasm_getglobal),
    TJS_CFUNC_DEF("getGlobalImportTypes", 1, tjs_wasm_getglobalimporttypes),
    TJS_CFUNC_DEF("getGlobalInfo", 2, tjs_wasm_getglobalinfo),
    TJS_CFUNC_DEF("getInstanceGlobal", 2, tjs_wasm_getinstanceglobal),
    TJS_CFUNC_DEF("getInstanceMemory", 1, tjs_wasm_getinstancememory),
    TJS_CFUNC_DEF("getInstanceTable", 2, tjs_wasm_getinstancetable),
    TJS_CFUNC_DEF("getMemoryBuffer", 1, tjs_wasm_getmemorybuffer),
    TJS_CFUNC_DEF("getModuleSource", 1, tjs_wasm_getmodulesource),
    TJS_CFUNC_DEF("getTableInfo", 2, tjs_wasm_gettableinfo),
    TJS_CFUNC_DEF("getWasiFunctionNames", 0, tjs_wasm_getwasifunctionnames),
    TJS_CFUNC_DEF("growMemory", 2, tjs_wasm_growmemory),
    TJS_CFUNC_DEF("matchesFuncImport", 4, tjs_wasm_matchesfuncimport),
    TJS_CFUNC_DEF("moduleExports", 1, tjs_wasm_moduleexports),
    TJS_CFUNC_DEF("moduleImports", 1, tjs_wasm_moduleimports),
    TJS_CFUNC_DEF("newGlobal", 4, tjs_wasm_newglobal),
    TJS_CFUNC_DEF("newMemory", 2, tjs_wasm_newmemory),
    TJS_CFUNC_DEF("newTable", 3, tjs_wasm_newtable),
    TJS_CFUNC_DEF("parseModule", 1, tjs_wasm_parsemodule),
    TJS_CFUNC_DEF("setFuncWrapper", 3, tjs_wasm_setfuncwrapper),
    TJS_CFUNC_DEF("setFuncrefFuncs", 2, tjs_wasm_setfuncreffuncs),
    TJS_CFUNC_DEF("setGlobal", 3, tjs_wasm_setglobal),
    TJS_CFUNC_DEF("tableFill", 5, tjs_wasm_tablefill),
    TJS_CFUNC_DEF("tableGet", 2, tjs_wasm_tableget),
    TJS_CFUNC_DEF("tableGrow", 4, tjs_wasm_tablegrow),
    TJS_CFUNC_DEF("tableSize", 1, tjs_wasm_tablesize),
    TJS_CFUNC_DEF("validate", 1, tjs_wasm_validate),
};

static const JSCFunctionListEntry tjs_wasm_instance_funcs[] = {
    TJS_CFUNC_DEF("callFunction", 1, tjs_wasm_callfunction),
};

void tjs__wasm_global_init(void) {
    /* By default, WAMR also logs warnings, for example about modules that Node.js accepts
     * silently. The reason why a module can't be loaded is in the exception. */
    wasm_runtime_set_log_level(WASM_LOG_LEVEL_FATAL);

    wasm_host_refs.resolve_func = tjs__wasm_resolve_func;
    wasm_host_refs.enlarge_table = tjs__wasm_enlarge_table;
    wasm_host_stored_refs.set_global = tjs__wasm_set_ref_global;
    wasm_host_stored_refs.release_elems = tjs__wasm_release_elems;
    wasm_host_stored_refs.retain_elems = tjs__wasm_retain_elems;
}

void tjs__wasm_state_free(TJSRuntime *qrt) {
    TJSWasmState *state = qrt->wasm_ctx.state;
    tjs__free(state->instances);
    tjs__free(state->externrefs);
    tjs__free(state);
    qrt->wasm_ctx.state = NULL;
}

void tjs__mod_wasm_init(JSContext *ctx, JSValue ns) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    qrt->wasm_ctx.state = tjs__mallocz(sizeof(TJSWasmState));
    CHECK_NOT_NULL(qrt->wasm_ctx.state);
    qrt->wasm_ctx.state->dropped_externref_limit = TJS__WASM_SWEEP_SIZE;
    qrt->wasm_ctx.state->wasi_exit_options = JS_UNDEFINED;

    /* Module object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WASM_MODULE, &tjs_wasm_module_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_MODULE), JS_NULL);

    /* Global object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WASM_GLOBAL, &tjs_wasm_global_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_GLOBAL), JS_NULL);

    /* Memory object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WASM_MEMORY, &tjs_wasm_memory_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_MEMORY), JS_NULL);

    /* Table object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WASM_TABLE, &tjs_wasm_table_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_TABLE), JS_NULL);

    /* Instance object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_WASM_INSTANCE, &tjs_wasm_instance_class), 0);
    JSValue proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_wasm_instance_funcs, countof(tjs_wasm_instance_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_WASM_INSTANCE), proto);

    JSValue obj = JS_NewObjectProto(ctx, JS_NULL);
    JS_SetPropertyFunctionList(ctx, obj, tjs_wasm_funcs, countof(tjs_wasm_funcs));

    JS_DefinePropertyValueStr(ctx, ns, "wasm", obj, JS_PROP_C_W_E);
}
