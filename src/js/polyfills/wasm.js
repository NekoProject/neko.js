import core from 'tjs:internal/core';
const wasm = core.wasm;

// Symbol-keyed hook table that tjs:wasi attaches to its import namespace. Shared
// via the global registry since the WASI implementation lives in another bundle.
const kWasiHooks = Symbol.for('tjs.wasi.hooks');

function getWasiHooks(ns) {
    return ns && typeof ns === 'object' ? ns[kWasiHooks] : undefined;
}

// funcref plumbing. WAMR (non-GC mode) represents a funcref as a plain function
// index that is only meaningful within its own module instance. We cannot hang a
// `#private` field off a bare function wrapper, so two module-scoped maps track
// the association between wrappers and their (instance, index):
//   funcIndexMap: wrapper  -> { instance, index }
//   funcWrappers: instance -> Map(index -> wrapper)
// funcWrappers gives a funcref a stable JS identity (the same funcref always
// reads back as the same wrapper, and a funcref to an exported function is the
// very object on `instance.exports`); funcIndexMap resolves a wrapper back to
// its index on writes and rejects funcrefs that belong to another instance.
const funcIndexMap = new WeakMap();
const funcWrappers = new WeakMap();

// Module-private invokers, captured from inside each class so Instance can
// reach the corresponding `#private` method without exposing it.
let isModule;
let getNativeModule;
let bindMemory;
let bindGlobal;
let isGlobal;
let linkGlobal;
let bindTable;


class CompileError extends Error {
    constructor(...args) {
        super(...args);
        this.name = 'CompileError';
    }
}

class LinkError extends Error {
    constructor(...args) {
        super(...args);
        this.name = 'LinkError';
    }
}

class RuntimeError extends Error {
    constructor(...args) {
        super(...args);
        this.name = 'RuntimeError';
    }
}


function getWasmError(e) {
    switch (e.wasmError) {
        case 'CompileError':
            return new CompileError(e.message);
        case 'LinkError':
            return new LinkError(e.message);
        case 'RuntimeError':
            return new RuntimeError(e.message);
        default:
            return new TypeError(`Invalid WASM error: ${e.wasmError}`);
    }
}

function callWasmFunction(name, ...args) {
    const instance = this;

    try {
        return instance.callFunction(name, ...args);
    } catch (e) {
        if (e.wasmError) {
            throw getWasmError(e);
        } else {
            throw e;
        }
    }
}

function callWasmFuncByIndex(instance, funcIndex, ...args) {
    try {
        return wasm.callFuncByIndex(instance, funcIndex, ...args);
    } catch (e) {
        if (e.wasmError) {
            throw getWasmError(e);
        } else {
            throw e;
        }
    }
}

function funcWrappersFor(instance) {
    let byIndex = funcWrappers.get(instance);

    if (!byIndex) {
        byIndex = new Map();
        funcWrappers.set(instance, byIndex);
    }

    return byIndex;
}

// Record an already-built wrapper (an export) as the canonical wrapper for its
// func index, so a funcref read of that function returns the same object.
function cacheFuncWrapper(instance, funcIndex, fn) {
    funcIndexMap.set(fn, { instance, index: funcIndex });

    const byIndex = funcWrappersFor(instance);

    if (!byIndex.has(funcIndex)) {
        byIndex.set(funcIndex, fn);
    }
}

// Convert a funcref (an instance-local function index) to its stable callable
// wrapper, creating and caching one for functions not reachable as exports.
function funcrefToJS(instance, funcIndex) {
    const byIndex = funcWrappersFor(instance);
    let fn = byIndex.get(funcIndex);

    if (!fn) {
        fn = (...args) => callWasmFuncByIndex(instance, funcIndex, ...args);
        funcIndexMap.set(fn, { instance, index: funcIndex });
        byIndex.set(funcIndex, fn);
    }

    return fn;
}

// Resolve a funcref JS value (null or a WebAssembly function) to the func index
// to store in `instance`. Throws if the value is not a funcref, or belongs to a
// different instance — WAMR funcref indices are instance-local, so a reference
// from another instance cannot be represented here.
function funcrefToIndex(instance, value, where) {
    if (value === null) {
        return null;
    }

    const ref = typeof value === 'function' ? funcIndexMap.get(value) : undefined;

    if (!ref) {
        throw new TypeError(`${where}: value must be null or a WebAssembly function`);
    }

    if (ref.instance !== instance) {
        throw new TypeError(`${where}: cannot store a funcref from a different WebAssembly.Instance`);
    }

    return ref.index;
}

// Validate a funcref value for a standalone (non-instance-backed) Global: it must
// be null or a WebAssembly function. Instance-backed globals resolve to an index
// via funcrefToIndex instead. Returns the value so it can be stored inline.
function validateFuncref(value, where) {
    if (value !== null && !(typeof value === 'function' && funcIndexMap.has(value))) {
        throw new TypeError(`${where}: value must be null or a WebAssembly function`);
    }

    return value;
}

function buildInstance(mod, funcDescs, globals) {
    try {
        return wasm.buildInstance(mod, funcDescs, globals);
    } catch (e) {
        if (e.wasmError) {
            throw getWasmError(e);
        } else {
            throw e;
        }
    }
}

function parseModule(buf) {
    try {
        return wasm.parseModule(buf);
    } catch (e) {
        if (e.wasmError) {
            throw getWasmError(e);
        } else {
            throw e;
        }
    }
}

class Module {
    #module;

    constructor(buf) {
        this.#module = parseModule(buf);
    }

    static {
        isModule = v => typeof v === 'object' && v !== null && #module in v;
        getNativeModule = m => m.#module;
    }

    static exports(module) {
        return wasm.moduleExports(module.#module);
    }

    static imports(module) {
        return wasm.moduleImports(module.#module);
    }
}

// Check what JS passes for a global import against the { type, mutable } that the
// module declares. Returns what buildInstance takes for it.
function resolveGlobalImport(value, declared, where) {
    if (isGlobal(value)) {
        return linkGlobal(value, declared, where);
    }

    if (typeof value !== 'number' && typeof value !== 'bigint') {
        throw new LinkError(`${where} is not a global`);
    }

    if (declared.mutable) {
        throw new LinkError(`${where} is mutable, so it must be a WebAssembly.Global`);
    }

    if (isReferenceType(declared.type)) {
        return null;
    }

    const expected = declared.type === 'i64' ? 'bigint' : 'number';

    if (typeof value !== expected) {
        throw new LinkError(`${where} must be a ${expected}, because the module declares it as ${declared.type}`);
    }

    return value;
}

/* Import support limitations:
 * - Table imports are not supported.
 * - A Global of type externref/funcref is checked against the declared type and
 *   exported again as the same object, but the module doesn't see its value:
 *   WAMR's representation of a reference only has a meaning in one instance.
 * - externref/funcref params and returns in imported functions are not
 *   supported due to WAMR bugs in invoke_native_raw for externref.
 *   externref works fine for exported functions, globals, and tables.
 * - Multi-value returns from imported functions are not supported.
 */
class Instance {
    #instance;
    #exports;

    constructor(module, importObject = {}) {
        const nativeModule = getNativeModule(module);

        // Detect a WASI import via its symbol-keyed hook table and configure it
        // before instantiation.
        let wasiHooks = null;

        for (const ns of Object.values(importObject)) {
            const hooks = getWasiHooks(ns);

            if (hooks) {
                hooks.configure(nativeModule);
                wasiHooks = hooks;
                break;
            }
        }

        // Validate and collect imports from importObject
        const moduleImports = Module.imports(module);
        const funcDescs = [];
        const memoryImports = [];
        // By position among the global imports, because a module can declare the same name
        // twice. One that is skipped here has no entry.
        const globalTypes = wasm.getGlobalImportTypes(nativeModule);
        const globals = { __proto__: null };
        // The Global that was passed, if it was one, for a module that exports it again.
        const importedGlobals = { __proto__: null };
        let globalCount = 0;

        for (const imp of moduleImports) {
            const ns = importObject[imp.module];
            const globalIndex = imp.kind === 'global' ? globalCount++ : undefined;

            // Skip WASI imports (resolved by WAMR internally)
            if (!ns || typeof ns !== 'object') {
                if (imp.module.startsWith('wasi_')) {
                    continue;
                }

                throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} module not found`);
            }

            // Skip WASI namespaces (resolved by WAMR internally)
            if (getWasiHooks(ns)) {
                continue;
            }

            const value = ns[imp.name];

            if (imp.kind === 'function') {
                if (typeof value !== 'function') {
                    throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} is not a function`);
                }

                funcDescs.push({ module: imp.module, name: imp.name, func: value });
            } else if (imp.kind === 'global') {
                globals[globalIndex] = resolveGlobalImport(value, globalTypes[globalIndex],
                    `WebAssembly.Instance(): Import #${imp.module}#${imp.name}`);

                if (isGlobal(value)) {
                    importedGlobals[globalIndex] = value;
                }
            } else if (imp.kind === 'memory') {
                if (!(value instanceof Memory)) {
                    throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} is not a memory`);
                }

                memoryImports.push(value);
            }
        }

        const instance = buildInstance(nativeModule, funcDescs, globals);

        // Wire up imported Memory objects to the WAMR instance
        for (const mem of memoryImports) {
            bindMemory(mem, instance);
        }

        if (wasiHooks) {
            wasiHooks.postInstantiate(instance);
        }

        const _exports = Module.exports(module);
        const exports = Object.create(null);

        for (const item of _exports) {
            if (item.kind === 'function') {
                const funcIdx = wasm.getFuncIndex(instance, item.name);

                // Reuse the cached wrapper when a function is exported under more
                // than one name, so every export of one function (and a funcref
                // pointing at it) shares a single identity, as the JS-API requires.
                let fn = funcIdx >= 0 ? funcWrappersFor(instance).get(funcIdx) : undefined;

                if (!fn) {
                    fn = callWasmFunction.bind(instance, item.name);

                    if (funcIdx >= 0) {
                        cacheFuncWrapper(instance, funcIdx, fn);
                    }
                }

                exports[item.name] = fn;
            } else if (item.kind === 'memory') {
                const mem = new Memory({ initial: 0 });

                bindMemory(mem, instance);
                exports[item.name] = mem;
            } else if (item.kind === 'global') {
                const info = wasm.getGlobalInfo(instance, item.name);
                const imported = importedGlobals[info.importIndex];

                if (imported) {
                    exports[item.name] = imported;
                } else {
                    const g = new Global({ value: 'i32' });

                    bindGlobal(g, instance, item.name, info);
                    exports[item.name] = g;
                }
            } else if (item.kind === 'table') {
                const info = wasm.getTableInfo(instance, item.name);
                const tbl = new Table({ element: info.element, initial: 0 });

                bindTable(tbl, instance, item.name);
                exports[item.name] = tbl;
            }
        }

        this.#instance = instance;
        this.#exports = Object.freeze(exports);
    }

    get exports() {
        return this.#exports;
    }
}

const WASM_PAGE_SIZE = 65536;

class Memory {
    #instance = null;
    #buffer;
    #initial;
    #maximum;

    constructor(descriptor) {
        if (typeof descriptor !== 'object' || descriptor === null) {
            throw new TypeError('WebAssembly.Memory(): Argument 0 must be a memory descriptor');
        }

        const initial = descriptor.initial;

        if (initial === undefined) {
            throw new TypeError('WebAssembly.Memory(): Property \'initial\' is required');
        }

        if (typeof initial !== 'number' || initial < 0 || initial !== (initial >>> 0)) {
            throw new TypeError('WebAssembly.Memory(): Property \'initial\' must be a non-negative integer');
        }

        const maximum = descriptor.maximum;

        if (maximum !== undefined) {
            if (typeof maximum !== 'number' || maximum < 0 || maximum !== (maximum >>> 0)) {
                throw new TypeError('WebAssembly.Memory(): Property \'maximum\' must be a non-negative integer');
            }

            if (maximum < initial) {
                throw new RangeError('WebAssembly.Memory(): Property \'maximum\' must be >= \'initial\'');
            }
        }

        // For standalone Memory objects (not yet backed by a WASM instance),
        // back it with a plain ArrayBuffer. bindMemory() flips it over to
        // using the WAMR-managed memory.
        this.#buffer = new ArrayBuffer(initial * WASM_PAGE_SIZE);
        this.#initial = initial;
        this.#maximum = maximum;
    }

    static {
        bindMemory = (mem, instance) => {
            mem.#instance = instance;
            mem.#buffer = null;
        };
    }

    get buffer() {
        if (this.#instance) {
            return wasm.getMemoryBuffer(this.#instance);
        }

        return this.#buffer;
    }

    grow(delta) {
        if (typeof delta !== 'number' || delta < 0 || delta !== (delta >>> 0)) {
            throw new TypeError('WebAssembly.Memory.grow(): Argument 0 must be a non-negative integer');
        }

        if (this.#instance) {
            return wasm.growMemory(this.#instance, delta);
        }

        // Standalone memory
        const oldByteLength = this.#buffer.byteLength;
        const oldPages = oldByteLength / WASM_PAGE_SIZE;
        const newPages = oldPages + delta;

        if (this.#maximum !== undefined && newPages > this.#maximum) {
            throw new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded');
        }

        const newBuffer = new ArrayBuffer(newPages * WASM_PAGE_SIZE);

        new Uint8Array(newBuffer).set(new Uint8Array(this.#buffer));
        this.#buffer = newBuffer;

        return oldPages;
    }
}

function isReferenceType(type) {
    return type === 'externref' || type === 'funcref';
}

function describeGlobal(type, mutable) {
    return mutable ? `mutable ${type}` : type;
}

function coerceGlobalValue(type, v) {
    switch (type) {
        case 'i32':
            return v | 0;
        case 'i64':
            return BigInt.asIntN(64, typeof v === 'bigint' ? v : BigInt(v));
        case 'f32':
            return Math.fround(v);
        case 'f64':
            return +v;
        case 'externref':
            return v;
        default:
            throw new TypeError(`WebAssembly.Global(): Invalid type '${type}'`);
    }
}

class Global {
    // Where the value is, once an instance uses it. Until then it is in #value.
    #native = null;
    // The instance that exports it, if it isn't one that JS created.
    #instance = null;
    #type;
    #mutable;
    #value;

    constructor(descriptor, value) {
        if (typeof descriptor !== 'object' || descriptor === null) {
            throw new TypeError('WebAssembly.Global(): Argument 0 must be a global descriptor');
        }

        const type = descriptor.value;
        const mutable = Boolean(descriptor.mutable);

        this.#type = type;
        this.#mutable = mutable;
        let initialValue;

        if (value !== undefined) {
            initialValue = value;
        } else if (type === 'i64') {
            initialValue = 0n;
        } else if (isReferenceType(type)) {
            initialValue = null;
        } else {
            initialValue = 0;
        }

        this.#value = type === 'funcref'
            ? validateFuncref(initialValue, 'WebAssembly.Global()')
            : coerceGlobalValue(type, initialValue);
    }

    static {
        bindGlobal = (g, instance, name, { type, mutable }) => {
            g.#native = wasm.getInstanceGlobal(instance, name);
            g.#instance = instance;
            g.#type = type;
            g.#mutable = mutable;
            g.#value = undefined;
        };

        // Not instanceof: JS can change the prototype of a Global, also in a start function,
        // and native code relies on the answer.
        isGlobal = value => typeof value === 'object' && value !== null && #native in value;

        // resolveGlobalImport for a Global.
        linkGlobal = (g, declared, where) => {
            if (g.#type !== declared.type || g.#mutable !== declared.mutable) {
                throw new LinkError(`${where} is a global of type ${describeGlobal(g.#type, g.#mutable)}, ` +
                    `but the module declares it as ${describeGlobal(declared.type, declared.mutable)}`);
            }

            if (isReferenceType(g.#type)) {
                return null;
            }

            if (g.#mutable && !g.#native) {
                g.#native = wasm.newGlobal(g.#type, g.#value);
                g.#value = undefined;
            }

            return g.#native ?? g.#value;
        };
    }

    get value() {
        if (this.#native) {
            const raw = wasm.getGlobal(this.#native);

            if (this.#type === 'funcref') {
                return raw === null ? null : funcrefToJS(this.#instance, raw);
            }

            return raw;
        }

        return this.#value;
    }

    set value(v) {
        if (!this.#mutable) {
            throw new TypeError('WebAssembly.Global.set(): Cannot set value of an immutable global');
        }

        if (this.#instance) {
            wasm.setGlobal(this.#native, this.#type === 'funcref'
                ? funcrefToIndex(this.#instance, v, 'WebAssembly.Global.set()')
                : v);

            return;
        }

        // Before looking at #native: converting v can run code that imports this Global.
        const value = this.#type === 'funcref'
            ? validateFuncref(v, 'WebAssembly.Global.set()')
            : coerceGlobalValue(this.#type, v);

        if (this.#native) {
            wasm.setGlobal(this.#native, value);
        } else {
            this.#value = value;
        }
    }

    valueOf() {
        return this.value;
    }
}

const VALID_TABLE_ELEMENTS = [ 'anyfunc', 'funcref', 'externref' ];

class Table {
    #instance = null;
    #name = null;
    #element;

    constructor(descriptor, _value) {
        if (typeof descriptor !== 'object' || descriptor === null) {
            throw new TypeError('WebAssembly.Table(): Argument 0 must be a table descriptor');
        }

        let element = descriptor.element;

        if (!VALID_TABLE_ELEMENTS.includes(element)) {
            throw new TypeError(`WebAssembly.Table(): Invalid element type '${element}'`);
        }

        // 'anyfunc' is the legacy name for 'funcref'
        if (element === 'anyfunc') {
            element = 'funcref';
        }

        const initial = descriptor.initial;

        if (initial === undefined) {
            throw new TypeError('WebAssembly.Table(): Property \'initial\' is required');
        }

        if (typeof initial !== 'number' || initial < 0 || initial !== (initial >>> 0)) {
            throw new TypeError('WebAssembly.Table(): Property \'initial\' must be a non-negative integer');
        }

        const maximum = descriptor.maximum;

        if (maximum !== undefined) {
            if (typeof maximum !== 'number' || maximum < 0 || maximum !== (maximum >>> 0)) {
                throw new TypeError('WebAssembly.Table(): Property \'maximum\' must be a non-negative integer');
            }

            if (maximum < initial) {
                throw new RangeError('WebAssembly.Table(): Property \'maximum\' must be >= \'initial\'');
            }
        }

        this.#element = element;
    }

    static {
        bindTable = (t, instance, name) => {
            t.#instance = instance;
            t.#name = name;
        };
    }

    get length() {
        if (this.#instance) {
            return wasm.tableSize(this.#instance, this.#name);
        }

        return 0;
    }

    get(index) {
        if (!this.#instance) {
            throw new RangeError('WebAssembly.Table.get(): Table is not backed by an instance');
        }

        const raw = wasm.tableGet(this.#instance, this.#name, index);

        if (this.#element === 'funcref') {
            return raw === null ? null : funcrefToJS(this.#instance, raw);
        }

        // externref: raw is already the JS value or null
        return raw;
    }

    set(index, value) {
        if (!this.#instance) {
            throw new RangeError('WebAssembly.Table.set(): Table is not backed by an instance');
        }

        if (this.#element === 'funcref') {
            wasm.tableSet(this.#instance, this.#name, index,
                funcrefToIndex(this.#instance, value, 'WebAssembly.Table.set()'));
        } else {
            wasm.tableSet(this.#instance, this.#name, index, value);
        }
    }

    grow(delta) {
        if (typeof delta !== 'number' || delta < 0 || delta !== (delta >>> 0)) {
            throw new TypeError('WebAssembly.Table.grow(): Argument 0 must be a non-negative integer');
        }

        if (!this.#instance) {
            throw new RangeError('WebAssembly.Table.grow(): Table is not backed by an instance');
        }

        return wasm.tableGrow(this.#instance, this.#name, delta);
    }
}

class WebAssembly {
    Module = Module;
    Instance = Instance;
    Memory = Memory;
    Global = Global;
    Table = Table;
    CompileError = CompileError;
    LinkError = LinkError;
    RuntimeError = RuntimeError;

    validate(src) {
        return wasm.validate(src);
    }

    async compile(src) {
        return new Module(src);
    }

    async instantiate(src, importObject) {
        if (isModule(src)) {
            return new Instance(src, importObject);
        }

        const module = await this.compile(src);
        const instance = new Instance(module, importObject);

        return { module, instance };
    }

    async compileStreaming(source) {
        const response = await source;

        if (!(response instanceof Response)) {
            throw new TypeError(
                'WebAssembly.compileStreaming requires a Response object or a promise resolving to one',
            );
        }

        if (!response.ok) {
            throw new TypeError(`WebAssembly.compileStreaming failed: HTTP status code ${response.status}`);
        }

        const contentType = response.headers.get('content-type');

        if (contentType && !contentType.includes('application/wasm')) {
            throw new TypeError(
                `WebAssembly.compileStreaming requires content type application/wasm, got ${contentType}`,
            );
        }

        const bytes = await response.arrayBuffer();

        return this.compile(bytes);
    }

    async instantiateStreaming(source, importObject) {
        const module = await this.compileStreaming(source);
        const instance = new Instance(module, importObject);

        return { module, instance };
    }
}


if (wasm) {
    Object.defineProperty(globalThis, 'WebAssembly', {
        enumerable: true,
        configurable: true,
        writable: true,
        value: new WebAssembly()
    });
}
