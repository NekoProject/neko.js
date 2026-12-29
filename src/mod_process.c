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
#include "utils.h"

#include <string.h>


typedef struct {
    TJSHandlePin pin;
    JSContext *ctx;
    JSValue onexit;
    bool closed;
    bool finalized;
    uv_process_t process;
} TJSProcess;

static void uv__close_cb(uv_handle_t *handle) {
    TJSProcess *p = handle->data;
    CHECK_NOT_NULL(p);
    p->closed = true;
    if (p->finalized) {
        tjs__free(p);
    }
}

static void maybe_close(TJSProcess *p) {
    if (!uv_is_closing((uv_handle_t *) &p->process)) {
        uv_close((uv_handle_t *) &p->process, uv__close_cb);
    }
}

/* Begin closing the handle at teardown (see TJSHandlePin.detach), so it is
 * closed without relying on the GC to collect and finalize the wrapper. */
static void tjs_process_detach(TJSHandlePin *pin) {
    maybe_close(list_entry(pin, TJSProcess, pin));
}

static void tjs_process_finalizer(JSRuntime *rt, JSValue val) {
    TJSProcess *p = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_PROCESS));
    if (p) {
        /* A pinned process holds a ref to itself, so it can't be finalized until
         * the pin is released (on exit or at teardown). */
        CHECK(JS_IsUndefined(p->pin.obj));
        JS_FreeValueRT(rt, p->onexit);
        p->finalized = true;
        if (p->closed) {
            tjs__free(p);
        } else {
            maybe_close(p);
        }
    }
}

static void tjs_process_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSProcess *p = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_PROCESS));
    if (p) {
        JS_MarkValue(rt, p->onexit, mark_func);
    }
}

static JSClassDef tjs_process_class = {
    "Process",
    .finalizer = tjs_process_finalizer,
    .gc_mark = tjs_process_mark,
};

static TJSProcess *tjs_process_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_PROCESS));
}

static JSValue tjs_process_kill(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSProcess *p = tjs_process_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }

    int sig_num = SIGTERM;
    if (!JS_IsUndefined(argv[0])) {
        const char *sig_str = JS_ToCString(ctx, argv[0]);
        sig_num = tjs_getsignum(sig_str);
        JS_FreeCString(ctx, sig_str);

        if (sig_num == -1) {
            return JS_ThrowRangeError(ctx, "Invalid signal specified");
        }
    }

    int r = uv_process_kill(&p->process, sig_num);
    if (r != 0) {
        return tjs_throw_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static JSValue tjs_process_pid_get(JSContext *ctx, JSValue this_val) {
    TJSProcess *p = tjs_process_get(ctx, this_val);
    if (!p) {
        return JS_EXCEPTION;
    }
    return JS_NewInt32(ctx, uv_process_get_pid(&p->process));
}

static void uv__exit_cb(uv_process_t *handle, int64_t exit_status, int term_signal) {
    TJSProcess *p = handle->data;
    CHECK_NOT_NULL(p);
    JSContext *ctx = p->ctx;

    JSValue arg = JS_NewObjectProto(ctx, JS_NULL);
    JS_DefinePropertyValueStr(ctx, arg, "exit_status", JS_NewInt32(ctx, exit_status), JS_PROP_C_W_E);
    JSValue sig = JS_NULL;
    if (term_signal != 0) {
        const char *name = tjs_getsig(term_signal);
        char number[16];
        if (!name) {
            /* Real-time signals have no name. */
            snprintf(number, sizeof(number), "SIG%d", term_signal);
            name = number;
        }
        sig = JS_NewString(ctx, name);
    }
    JS_DefinePropertyValueStr(ctx, arg, "term_signal", sig, JS_PROP_C_W_E);

    tjs_call_handler(ctx, p->onexit, 1, &arg);
    JS_FreeValue(ctx, p->onexit);
    p->onexit = JS_UNDEFINED;
    JS_FreeValue(ctx, arg);

    tjs__handle_unpin(ctx, &p->pin);

    maybe_close(p);
}

#ifdef _WIN32
/* Windows ignores dots and spaces at the end of a file name. */
static bool is_batch_file(const char *file) {
    size_t len = strlen(file);
    while (len > 0 && (file[len - 1] == '.' || file[len - 1] == ' ')) {
        len--;
    }
    return len >= 4 && (strncasecmp(file + len - 4, ".bat", 4) == 0 || strncasecmp(file + len - 4, ".cmd", 4) == 0);
}
#endif

static JSValue tjs_spawn(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    JSValue ret;

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_PROCESS));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSProcess *p = tjs__mallocz(sizeof(*p));
    if (!p) {
        JS_FreeValue(ctx, obj);
        return JS_ThrowOutOfMemory(ctx);
    }

    p->ctx = ctx;
    p->onexit = JS_UNDEFINED;
    p->process.data = p;
    p->pin.obj = JS_UNDEFINED;
    p->pin.detach = tjs_process_detach;

    uv_process_options_t options;
    memset(&options, 0, sizeof(uv_process_options_t));

    options.flags = UV_PROCESS_WINDOWS_FILE_PATH_EXACT_NAME;

    uv_stdio_container_t stdio[3];
    stdio[0].flags = UV_INHERIT_FD;
    stdio[0].data.fd = STDIN_FILENO;
    stdio[1].flags = UV_INHERIT_FD;
    stdio[1].data.fd = STDOUT_FILENO;
    stdio[2].flags = UV_INHERIT_FD;
    stdio[2].data.fd = STDERR_FILENO;
    options.stdio_count = 3;
    options.stdio = stdio;

    /* args */
    JSValue arg0 = argv[0];

    if (JS_IsString(arg0)) {
        options.args = js_mallocz(ctx, sizeof(*options.args) * 2);
        if (!options.args) {
            goto fail;
        }
        const char *arg0_str = tjs_to_cstring_without_nul(ctx, arg0, "argument");
        if (!arg0_str) {
            goto fail;
        }
        options.args[0] = js_strdup(ctx, arg0_str);
        JS_FreeCString(ctx, arg0_str);
        if (!options.args[0]) {
            goto fail;
        }
    } else if (JS_IsArray(arg0)) {
        JSValue js_length = JS_GetPropertyStr(ctx, arg0, "length");
        uint64_t len;
        if (JS_ToIndex(ctx, &len, js_length)) {
            JS_FreeValue(ctx, js_length);
            goto fail;
        }
        JS_FreeValue(ctx, js_length);
        options.args = js_mallocz(ctx, sizeof(*options.args) * (len + 1));
        if (!options.args) {
            goto fail;
        }
        for (int i = 0; i < len; i++) {
            JSValue v = JS_GetPropertyUint32(ctx, arg0, i);
            if (JS_IsException(v)) {
                goto fail;
            }
            const char *arg_str = tjs_to_cstring_without_nul(ctx, v, "argument");
            JS_FreeValue(ctx, v);
            if (!arg_str) {
                goto fail;
            }
            options.args[i] = js_strdup(ctx, arg_str);
            JS_FreeCString(ctx, arg_str);
            if (!options.args[i]) {
                goto fail;
            }
        }
    } else {
        JS_ThrowTypeError(ctx, "only string and array are allowed");
        goto fail;
    }

    options.file = options.args[0];

    JSValue arg1 = argv[1];

    if (!JS_IsUndefined(arg1)) {
        /* env */
        JSValue js_env = JS_GetPropertyStr(ctx, arg1, "env");
        if (JS_IsObject(js_env)) {
            JSPropertyEnum *ptab;
            uint32_t plen;
            if (JS_GetOwnPropertyNames(ctx, &ptab, &plen, js_env, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY)) {
                JS_FreeValue(ctx, js_env);
                goto fail;
            }
            options.env = js_mallocz(ctx, sizeof(*options.env) * (plen + 1));
            if (!options.env) {
                JS_FreePropertyEnum(ctx, ptab, plen);
                JS_FreeValue(ctx, js_env);
                goto fail;
            }
            for (int i = 0; i < plen; i++) {
                JSValue prop = JS_GetProperty(ctx, js_env, ptab[i].atom);
                if (JS_IsException(prop)) {
                    JS_FreePropertyEnum(ctx, ptab, plen);
                    JS_FreeValue(ctx, js_env);
                    goto fail;
                }
                JSValue name = JS_AtomToValue(ctx, ptab[i].atom);
                const char *key = tjs_to_cstring_without_nul(ctx, name, "name in env");
                const char *value = key ? tjs_to_cstring_without_nul(ctx, prop, "value in env") : NULL;
                JS_FreeValue(ctx, name);
                JS_FreeValue(ctx, prop);
                if (value) {
                    size_t len = strlen(key) + strlen(value) + 2; /* KEY=VALUE\0 */
                    options.env[i] = js_malloc(ctx, len);
                    if (options.env[i]) {
                        snprintf(options.env[i], len, "%s=%s", key, value);
                    }
                }
                JS_FreeCString(ctx, key);
                JS_FreeCString(ctx, value);
                if (!options.env[i]) {
                    JS_FreePropertyEnum(ctx, ptab, plen);
                    JS_FreeValue(ctx, js_env);
                    goto fail;
                }
            }
            JS_FreePropertyEnum(ctx, ptab, plen);
        }
        JS_FreeValue(ctx, js_env);

        /* cwd */
        JSValue js_cwd = JS_GetPropertyStr(ctx, arg1, "cwd");
        if (JS_IsException(js_cwd)) {
            goto fail;
        }
        if (!JS_IsUndefined(js_cwd)) {
            const char *cwd_str = tjs_to_cstring_without_nul(ctx, js_cwd, "cwd");
            if (!cwd_str) {
                JS_FreeValue(ctx, js_cwd);
                goto fail;
            }
            options.cwd = js_strdup(ctx, cwd_str);
            JS_FreeCString(ctx, cwd_str);
            if (!options.cwd) {
                JS_FreeValue(ctx, js_cwd);
                goto fail;
            }
        }
        JS_FreeValue(ctx, js_cwd);

        /* uid */
        JSValue js_uid = JS_GetPropertyStr(ctx, arg1, "uid");
        if (JS_IsException(js_uid)) {
            goto fail;
        }
        uint32_t uid;
        if (!JS_IsUndefined(js_uid)) {
            if (JS_ToUint32(ctx, &uid, js_uid)) {
                JS_FreeValue(ctx, js_uid);
                goto fail;
            }
            options.uid = uid;
            options.flags |= UV_PROCESS_SETUID;
        }
        JS_FreeValue(ctx, js_uid);

        /* gid */
        JSValue js_gid = JS_GetPropertyStr(ctx, arg1, "gid");
        if (JS_IsException(js_gid)) {
            goto fail;
        }
        uint32_t gid;
        if (!JS_IsUndefined(js_gid)) {
            if (JS_ToUint32(ctx, &gid, js_gid)) {
                JS_FreeValue(ctx, js_gid);
                goto fail;
            }
            options.gid = gid;
            options.flags |= UV_PROCESS_SETGID;
        }
        JS_FreeValue(ctx, js_gid);

        /* windowsVerbatimArguments */
        JSValue js_verbatim = JS_GetPropertyStr(ctx, arg1, "windowsVerbatimArguments");
        if (JS_IsException(js_verbatim)) {
            goto fail;
        }
        if (!JS_IsUndefined(js_verbatim) && !JS_IsNull(js_verbatim)) {
            if (!JS_IsBool(js_verbatim)) {
                JS_FreeValue(ctx, js_verbatim);
                JS_ThrowTypeError(ctx, "windowsVerbatimArguments must be a boolean");
                goto fail;
            }
            if (JS_ToBool(ctx, js_verbatim)) {
                options.flags |= UV_PROCESS_WINDOWS_VERBATIM_ARGUMENTS;
            }
        }
        JS_FreeValue(ctx, js_verbatim);

        /* stdio */
        JSValue js_stdin = JS_GetPropertyStr(ctx, arg1, "stdin");
        if (!JS_IsException(js_stdin) && !JS_IsUndefined(js_stdin)) {
            uv_stream_t *stream = tjs_pipe_get_stream(ctx, js_stdin);
            if (stream) {
                stdio[0].flags = UV_CREATE_PIPE | UV_READABLE_PIPE;
                stdio[0].data.stream = stream;
            } else if (JS_IsString(js_stdin)) {
                const char *in = JS_ToCString(ctx, js_stdin);
                if (strcmp(in, "inherit") == 0) {
                    stdio[0].flags = UV_INHERIT_FD;
                    stdio[0].data.fd = STDIN_FILENO;
                } else if (strcmp(in, "ignore") == 0) {
                    stdio[0].flags = UV_IGNORE;
                }
                JS_FreeCString(ctx, in);
            }
        }
        JS_FreeValue(ctx, js_stdin);

        JSValue js_stdout = JS_GetPropertyStr(ctx, arg1, "stdout");
        if (!JS_IsException(js_stdout) && !JS_IsUndefined(js_stdout)) {
            uv_stream_t *stream = tjs_pipe_get_stream(ctx, js_stdout);
            if (stream) {
                stdio[1].flags = UV_CREATE_PIPE | UV_WRITABLE_PIPE;
                stdio[1].data.stream = stream;
            } else if (JS_IsString(js_stdout)) {
                const char *out = JS_ToCString(ctx, js_stdout);
                if (strcmp(out, "inherit") == 0) {
                    stdio[1].flags = UV_INHERIT_FD;
                    stdio[1].data.fd = STDOUT_FILENO;
                } else if (strcmp(out, "ignore") == 0) {
                    stdio[1].flags = UV_IGNORE;
                }
                JS_FreeCString(ctx, out);
            }
        }
        JS_FreeValue(ctx, js_stdout);

        JSValue js_stderr = JS_GetPropertyStr(ctx, arg1, "stderr");
        if (!JS_IsException(js_stderr) && !JS_IsUndefined(js_stderr)) {
            uv_stream_t *stream = tjs_pipe_get_stream(ctx, js_stderr);
            if (stream) {
                stdio[2].flags = UV_CREATE_PIPE | UV_WRITABLE_PIPE;
                stdio[2].data.stream = stream;
            } else if (JS_IsString(js_stderr)) {
                const char *err = JS_ToCString(ctx, js_stderr);
                if (strcmp(err, "inherit") == 0) {
                    stdio[2].flags = UV_INHERIT_FD;
                    stdio[2].data.fd = STDERR_FILENO;
                } else if (strcmp(err, "ignore") == 0) {
                    stdio[2].flags = UV_IGNORE;
                }
                JS_FreeCString(ctx, err);
            }
        }
        JS_FreeValue(ctx, js_stderr);

        /* onexit */
        JSValue js_onexit = JS_GetPropertyStr(ctx, arg1, "onexit");
        if (!JS_IsFunction(ctx, js_onexit)) {
            JS_FreeValue(ctx, js_onexit);
            JS_ThrowTypeError(ctx, "onexit must be a function");
            goto fail;
        }
        p->onexit = js_onexit;
    } else {
        JS_ThrowTypeError(ctx, "onexit must be a function");
        goto fail;
    }

#ifdef _WIN32
    /* Windows runs a batch file with cmd.exe, which parses the arguments again: "a&calc.exe" would
     * run calc.exe. They can't always be escaped, so refuse the file, as Node.js does. */
    if (options.file && is_batch_file(options.file)) {
        tjs_throw_errno(ctx, UV_EINVAL);
        goto fail;
    }
#endif

    options.exit_cb = uv__exit_cb;

    int r = uv_spawn(tjs_get_loop(ctx), &p->process, &options);
    if (r != 0) {
        tjs_throw_errno(ctx, r);
        /* uv_spawn registers the handle with the loop even when it fails, so it
         * must be closed (uv__close_cb then frees p), not freed right away. */
        JS_FreeValue(ctx, p->onexit);
        p->onexit = JS_UNDEFINED;
        p->finalized = true;
        uv_close((uv_handle_t *) &p->process, uv__close_cb);
        JS_FreeValue(ctx, obj);
        ret = JS_EXCEPTION;
        goto cleanup;
    }

    JS_SetOpaque(obj, p);
    ret = obj;
    tjs__handle_pin(ctx, &p->pin, obj);
    goto cleanup;

fail:
    JS_FreeValue(ctx, p->onexit);
    tjs__free(p);
    JS_FreeValue(ctx, obj);
    ret = JS_EXCEPTION;
cleanup:
    if (options.args) {
        for (int i = 0; options.args[i] != NULL; i++) {
            js_free(ctx, options.args[i]);
        }
        js_free(ctx, options.args);
    }
    if (options.env) {
        for (int i = 0; options.env[i] != NULL; i++) {
            js_free(ctx, options.env[i]);
        }
        js_free(ctx, options.env);
    }
    if (options.cwd) {
        js_free(ctx, (void *) options.cwd);
    }

    return ret;
}

#ifndef _WIN32
static JSValue tjs_exec(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    JSValue ret;

    char **args = NULL;

    /* args */
    JSValue arg0 = argv[0];

    if (JS_IsString(arg0)) {
        args = js_mallocz(ctx, sizeof(*args) * 2);
        if (!args) {
            goto fail;
        }
        const char *arg0_str = tjs_to_cstring_without_nul(ctx, arg0, "argument");
        if (!arg0_str) {
            goto fail;
        }
        args[0] = js_strdup(ctx, arg0_str);
        JS_FreeCString(ctx, arg0_str);
        if (!args[0]) {
            goto fail;
        }
    } else if (JS_IsArray(arg0)) {
        JSValue js_length = JS_GetPropertyStr(ctx, arg0, "length");
        uint64_t len;
        if (JS_ToIndex(ctx, &len, js_length)) {
            JS_FreeValue(ctx, js_length);
            goto fail;
        }
        JS_FreeValue(ctx, js_length);
        args = js_mallocz(ctx, sizeof(*args) * (len + 1));
        if (!args) {
            goto fail;
        }
        for (int i = 0; i < len; i++) {
            JSValue v = JS_GetPropertyUint32(ctx, arg0, i);
            if (JS_IsException(v)) {
                goto fail;
            }
            const char *arg_str = tjs_to_cstring_without_nul(ctx, v, "argument");
            JS_FreeValue(ctx, v);
            if (!arg_str) {
                goto fail;
            }
            args[i] = js_strdup(ctx, arg_str);
            JS_FreeCString(ctx, arg_str);
            if (!args[i]) {
                goto fail;
            }
        }
    } else {
        JS_ThrowTypeError(ctx, "only string and array are allowed");
        goto fail;
    }

    int r = execvp(args[0], args);
    tjs_throw_errno(ctx, r);

fail:
    ret = JS_EXCEPTION;

    if (args) {
        for (int i = 0; args[i] != NULL; i++) {
            js_free(ctx, args[i]);
        }
        js_free(ctx, args);
    }

    return ret;
}
#endif

static JSValue tjs_kill(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    int32_t pid;
    if (JS_IsUndefined(argv[0]) || JS_ToInt32(ctx, &pid, argv[0])) {
        return JS_ThrowTypeError(ctx, "expected an integer");
    }

    int sig_num = SIGTERM;
    if (!JS_IsUndefined(argv[1])) {
        const char *sig_str = JS_ToCString(ctx, argv[1]);
        sig_num = tjs_getsignum(sig_str);
        JS_FreeCString(ctx, sig_str);

        if (sig_num == -1) {
            return JS_ThrowRangeError(ctx, "Invalid signal specified");
        }
    }

    int r = uv_kill(pid, sig_num);
    if (r != 0) {
        return tjs_throw_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static const JSCFunctionListEntry tjs_process_proto_funcs[] = {
    TJS_CFUNC_DEF("kill", 1, tjs_process_kill),
    JS_CGETSET_DEF("pid", tjs_process_pid_get, NULL),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "Process", JS_PROP_CONFIGURABLE),
};

static const JSCFunctionListEntry tjs_process_funcs[] = {
    TJS_CFUNC_DEF("spawn", 2, tjs_spawn),
    TJS_CFUNC_DEF("kill", 2, tjs_kill),
#ifndef _WIN32
    TJS_CFUNC_DEF("exec", 1, tjs_exec),
#endif
};

void tjs__mod_process_init(JSContext *ctx, JSValue ns) {
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_PROCESS, &tjs_process_class), 0);
    JSValue proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_process_proto_funcs, countof(tjs_process_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_PROCESS), proto);

    JS_SetPropertyFunctionList(ctx, ns, tjs_process_funcs, countof(tjs_process_funcs));
}
