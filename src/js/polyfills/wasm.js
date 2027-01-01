import core from 'tjs:internal/core';

import { registerCloneable } from './cloneable.js';

const wasm = core.wasm;

// The { options, name } of every function that tjs:wasi has put on a `wasiImport`. WAMR
// implements them, so an import that gets one is linked by its name. Not a property of the
// function, because a Proxy around it would have that as well and never be called.
const wasiFunctions = new WeakMap();

core.wasiFunctions = wasiFunctions;

// The options of the WASI object whose proc_exit() a RuntimeError stands for. start() of tjs:wasi
// looks there, because JS functions that `_start` calls can pass such an error on.
const wasiExits = new WeakMap();

core.wasiExits = wasiExits;

// The { instance, index } of every function that wraps one of a module: its native instance
// and its index there. The native instance has the wrappers by index, so the same funcref
// always reads back as the same wrapper, and a funcref to an exported function is the very
// object on `instance.exports`.
const funcRefs = new WeakMap();

// Module-private invokers, captured from inside each class so Instance can
// reach the corresponding `#private` method without exposing it.
let isModule;
let getNativeModule;
let isMemory;
let getNativeMemory;
let bindMemory;
let bindGlobal;
let isGlobal;
let linkGlobal;
let isTable;
let getNativeTable;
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


function newRuntimeError({ message, wasiOptions, wasiExitCode }) {
    const error = new RuntimeError(message);

    if (wasiOptions) {
        wasiOptions.exitCode = wasiExitCode;
        wasiExits.set(error, wasiOptions);
    }

    return error;
}

// What the caller gets for something that native code threw: an instance of the class that it
// names in `wasmError`, or else the very value. That one can be anything, because an imported
// function and the valueOf() of an argument or a result throw what they like.
function getWasmError(e) {
    switch (Error.isError(e) ? e.wasmError : undefined) {
        case 'CompileError':
            return new CompileError(e.message);
        case 'LinkError':
            return new LinkError(e.message);
        case 'RuntimeError':
            return newRuntimeError(e);
        default:
            return e;
    }
}

function callWasmFunction(name, ...args) {
    const instance = this;

    try {
        return instance.callFunction(name, ...args);
    } catch (e) {
        throw getWasmError(e);
    }
}

function callWasmFuncByIndex(instance, funcIndex, ...args) {
    try {
        return wasm.callFuncByIndex(instance, funcIndex, ...args);
    } catch (e) {
        throw getWasmError(e);
    }
}

// Make `fn` what JS sees as this function of the instance.
function setFuncWrapper(instance, index, fn) {
    funcRefs.set(fn, { __proto__: null, instance, index });
    wasm.setFuncWrapper(instance, index, fn);
}

// Convert a funcref that native code returned. It is an [instance, index] for a function
// that JS hadn't seen yet, which isn't an export.
function funcrefToJS(ref) {
    if (ref === null || typeof ref === 'function') {
        return ref;
    }

    const instance = ref[0];
    const index = ref[1];
    // A call can return the same function twice.
    let fn = wasm.getFuncWrapper(instance, index);

    if (!fn) {
        fn = wrapFuncrefFunction(instance, index) ??
            ((...args) => callWasmFuncByIndex(instance, index, ...args));
        setFuncWrapper(instance, index, fn);
    }

    return fn;
}

const NULL_FUNCREF = { __proto__: null, instance: null, index: 0 };

// The other way round: what native code takes for null or a WebAssembly function, or
// undefined if the value is neither.
function toNativeFuncref(value) {
    if (value === null) {
        return NULL_FUNCREF;
    }

    return typeof value === 'function' ? funcRefs.get(value) : undefined;
}

// The same, but throws if the value is neither.
function funcrefFromJS(value, where) {
    const ref = toNativeFuncref(value);

    if (!ref) {
        throw new TypeError(`${where}: value must be null or a WebAssembly function`);
    }

    return ref;
}

// A wrapper for a function that takes or returns funcrefs, or undefined for any other one:
// those don't pay for the conversion.
function wrapFuncrefFunction(instance, index) {
    const positions = wasm.getFuncrefPositions(instance, index);

    if (!positions) {
        return undefined;
    }

    const { params, results, resultCount } = positions;

    return (...args) => {
        // Native code throws for the undefined ones, once it has converted the arguments
        // before them.
        for (const i of params) {
            args[i] = toNativeFuncref(args[i]);
        }

        const ret = callWasmFuncByIndex(instance, index, ...args);

        if (resultCount === 1) {
            return results.length === 1 ? funcrefToJS(ret) : ret;
        }

        for (const i of results) {
            ret[i] = funcrefToJS(ret[i]);
        }

        return ret;
    };
}

// Validate a funcref value for a Global or Table that no instance uses yet, which keeps the
// value itself. Returns it so it can be stored inline.
function validateFuncref(value, where) {
    funcrefFromJS(value, where);

    return value;
}

// The conversion that WebIDL calls [EnforceRange] unsigned long.
function toUnsignedLong(value, where) {
    const number = +value;

    if (!(number >= 0 && number < 2 ** 32)) {
        throw new TypeError(`${where} must be a number from 0 to 4294967295`);
    }

    return number >>> 0;
}

function buildInstance(mod, funcs, globals, memory, tables, wasiOptions, wrappers, wasiNames) {
    try {
        return wasm.buildInstance(mod, funcs, globals, memory, tables, wasiOptions, wrappers, wasiNames);
    } catch (e) {
        throw getWasmError(e);
    }
}

core.callWasiFunction = (instance, index, args) => {
    try {
        return wasm.callWasiFunction(instance, index, ...args);
    } catch (e) {
        throw getWasmError(e);
    }
};

function parseModule(buf) {
    try {
        return wasm.parseModule(buf);
    } catch (e) {
        throw getWasmError(e);
    }
}

// (module (import "" "" (memory 0)))
const MEMORY_IMPORT = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 2, 6, 1, 0, 0, 2, 0, 0);
let memoryModule;

// A native instance with the memory of another one, but with the options of this WASI object.
core.newWasiInstance = (instance, wasiOptions) => {
    memoryModule ??= parseModule(MEMORY_IMPORT);

    return buildInstance(memoryModule, {}, {}, wasm.getInstanceMemory(instance), {}, wasiOptions, {}, {});
};

// The bytes for the constructor are from another Module.
const kCopy = Symbol('kCopy');

class Module {
    #module;

    // The default value makes Module.length 1, as in the JS-API.
    constructor(buf, token = undefined) {
        core.markCloneable(this);
        this.#module = token === kCopy ? wasm.copyModule(buf) : parseModule(buf);
    }

    static {
        registerCloneable(
            object => (#module in object ? { source: wasm.getModuleSource(object.#module) } : undefined),
            ({ source }) => new Module(source, kCopy)
        );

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

// The native storage of a Global that JS created, or of a value that it passes instead of one.
// The value is valid for the type.
function newNativeGlobal(type, mutable, value, where) {
    if (type === 'funcref') {
        const { instance, index } = funcrefFromJS(value, where);

        return wasm.newGlobal(type, mutable, instance, index);
    }

    return wasm.newGlobal(type, mutable, value);
}

// Check what JS passes for a global import against the { type, mutable } that the
// module declares. Returns what buildInstance takes for it.
function resolveGlobalImport(value, { type, mutable }, where) {
    if (isGlobal(value)) {
        return linkGlobal(value, { type, mutable }, where);
    }

    if (mutable) {
        throw new LinkError(`${where} is mutable, so it must be a WebAssembly.Global`);
    }

    switch (type) {
        case 'externref':
            return newNativeGlobal(type, mutable, value, where);
        case 'funcref':
            if (!toNativeFuncref(value)) {
                throw new LinkError(`${where} must be null or a WebAssembly function, ` +
                    'because the module declares it as funcref');
            }

            return newNativeGlobal(type, mutable, value, where);
        case 'v128':
            throw new LinkError(`${where} must be a WebAssembly.Global, because the module declares it as v128`);
    }

    const expected = type === 'i64' ? 'bigint' : 'number';

    if (typeof value !== expected) {
        throw new LinkError(`${where} must be a ${expected}, because the module declares it as ${type}`);
    }

    return value;
}

// WebIDL converts the arguments before anything else happens, so a module that imports nothing
// is no exception.
function checkImportObject(importObject, where) {
    if (importObject === null ||
        (importObject !== undefined && typeof importObject !== 'object' && typeof importObject !== 'function')) {
        throw new TypeError(`${where}: Argument 1 must be an object`);
    }
}

class Instance {
    #instance;
    #exports;
    // Of each WASI object that it has functions of. WAMR uses the first ones for the instance.
    #wasiOptions;

    static {
        // For start() and initialize() of tjs:wasi, which is in another bundle.
        core.getWasmInstance = value => (typeof value === 'object' && value !== null && #instance in value
            ? { instance: value.#instance, wasiOptions: value.#wasiOptions }
            : undefined);
    }

    // The default has no prototype, because a module can import from names like "constructor".
    constructor(module, importObject = { __proto__: null }) {
        core.markUncloneable(this);

        const nativeModule = getNativeModule(module);

        checkImportObject(importObject, 'WebAssembly.Instance()');

        // Validate and collect imports from importObject
        const moduleImports = Module.imports(module);
        const wasiOptions = [];
        // By position among the function imports, because a module can import the same name
        // twice.
        const funcs = { __proto__: null };
        // The names of those that are functions of the first WASI object, which WAMR links itself.
        // One of another object must not run with the options of the first, so it stays a JS
        // function.
        const wasiNames = { __proto__: null };
        // Those that are functions of an instance already, which stay the same object for JS.
        // For any other one, this instance makes a new function.
        const wrappers = { __proto__: null };
        let funcCount = 0;
        // A module has at most one memory: this is the imported one, or else its own,
        // from the first export on.
        let memory;
        // By position among the global imports, because a module can declare the same name
        // twice.
        const globalTypes = wasm.getGlobalImportTypes(nativeModule);
        const globals = { __proto__: null };
        // The Global that was passed, if it was one, for a module that exports it again.
        const importedGlobals = { __proto__: null };
        let globalCount = 0;
        // By position among the tables of the module, where the imported ones come first.
        // The module's own ones are added when they are exported.
        const tables = { __proto__: null };
        const nativeTables = { __proto__: null };
        let tableCount = 0;

        for (const imp of moduleImports) {
            const ns = importObject[imp.module];
            const funcIndex = imp.kind === 'function' ? funcCount++ : undefined;
            const globalIndex = imp.kind === 'global' ? globalCount++ : undefined;
            const tableIndex = imp.kind === 'table' ? tableCount++ : undefined;

            if (ns === null || (typeof ns !== 'object' && typeof ns !== 'function')) {
                throw new TypeError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name}: ` +
                    'module is not an object or function');
            }

            const value = ns[imp.name];

            if (imp.kind === 'function') {
                if (typeof value !== 'function') {
                    throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} is not a function`);
                }

                const wasiFunction = wasiFunctions.get(value);

                funcs[funcIndex] = value;

                if (wasiFunction) {
                    if (!wasiOptions.includes(wasiFunction.options)) {
                        wasiOptions.push(wasiFunction.options);
                    }

                    if (wasiFunction.options === wasiOptions[0]) {
                        wasiNames[funcIndex] = wasiFunction.name;
                    }
                }

                const ref = funcRefs.get(value);

                if (ref) {
                    if (!wasm.matchesFuncImport(nativeModule, funcIndex, ref.instance, ref.index)) {
                        throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name}: ` +
                            'imported function does not match the expected type');
                    }

                    wrappers[funcIndex] = value;
                }
            } else if (imp.kind === 'global') {
                globals[globalIndex] = resolveGlobalImport(value, globalTypes[globalIndex],
                    `WebAssembly.Instance(): Import #${imp.module}#${imp.name}`);

                if (isGlobal(value)) {
                    importedGlobals[globalIndex] = value;
                }
            } else if (imp.kind === 'memory') {
                if (!isMemory(value)) {
                    throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} is not a memory`);
                }

                memory = value;
            } else if (imp.kind === 'table') {
                if (!isTable(value)) {
                    throw new LinkError(`WebAssembly.Instance(): Import #${imp.module}#${imp.name} is not a table`);
                }

                tables[tableIndex] = value;
                nativeTables[tableIndex] = getNativeTable(value);
            }
        }

        const instance = buildInstance(nativeModule, funcs, globals, memory && getNativeMemory(memory),
            nativeTables, wasiOptions[0], wrappers, wasiNames);

        const _exports = Module.exports(module);
        const exports = Object.create(null);

        for (const item of _exports) {
            if (item.kind === 'function') {
                const index = wasm.getFuncIndex(instance, item.name);

                // Reuse the wrapper when a function is exported under more than one name,
                // when the start function has already shown it to JS, or when it was imported
                // from another instance, so that it has a single identity, as the JS-API
                // requires.
                let fn = wasm.getFuncWrapper(instance, index);

                if (!fn) {
                    fn = wrapFuncrefFunction(instance, index) ?? callWasmFunction.bind(instance, item.name);
                    setFuncWrapper(instance, index, fn);
                }

                exports[item.name] = fn;
            } else if (item.kind === 'memory') {
                if (!memory) {
                    memory = new Memory({ initial: 0 });
                    bindMemory(memory, wasm.getInstanceMemory(instance));
                }

                exports[item.name] = memory;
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

                if (!tables[info.index]) {
                    tables[info.index] = new Table({ element: info.element, initial: 0 });
                    bindTable(tables[info.index], wasm.getInstanceTable(instance, info.index));
                }

                exports[item.name] = tables[info.index];
            }
        }

        this.#instance = instance;
        this.#wasiOptions = wasiOptions;
        this.#exports = Object.freeze(exports);
    }

    get exports() {
        return this.#exports;
    }
}

const MAX_MEMORY_PAGES = 65536;

class Memory {
    #native;

    constructor(descriptor) {
        core.markUncloneable(this);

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

        if (initial > MAX_MEMORY_PAGES) {
            throw new RangeError(`WebAssembly.Memory(): Property 'initial' must be <= ${MAX_MEMORY_PAGES}`);
        }

        const maximum = descriptor.maximum;

        if (maximum !== undefined) {
            if (typeof maximum !== 'number' || maximum < 0 || maximum !== (maximum >>> 0)) {
                throw new TypeError('WebAssembly.Memory(): Property \'maximum\' must be a non-negative integer');
            }

            if (maximum > MAX_MEMORY_PAGES) {
                throw new RangeError(`WebAssembly.Memory(): Property 'maximum' must be <= ${MAX_MEMORY_PAGES}`);
            }

            if (maximum < initial) {
                throw new RangeError('WebAssembly.Memory(): Property \'maximum\' must be >= \'initial\'');
            }
        }

        this.#native = wasm.newMemory(initial, maximum);
    }

    static {
        // Not instanceof, for the same reason as isGlobal.
        isMemory = value => typeof value === 'object' && value !== null && #native in value;
        getNativeMemory = mem => mem.#native;

        bindMemory = (mem, native) => {
            mem.#native = native;
        };
    }

    get buffer() {
        return wasm.getMemoryBuffer(this.#native);
    }

    grow(delta) {
        if (typeof delta !== 'number' || delta < 0 || delta !== (delta >>> 0)) {
            throw new TypeError('WebAssembly.Memory.grow(): Argument 0 must be a non-negative integer');
        }

        return wasm.growMemory(this.#native, delta);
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
            return BigInt.asIntN(64, v);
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

    // The default value makes Global.length 1, as in the JS-API.
    constructor(descriptor, value = undefined) {
        core.markUncloneable(this);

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
        } else if (type === 'externref') {
            initialValue = undefined;
        } else if (type === 'funcref') {
            // As in a Table's methods: a missing value is null, but undefined is an error.
            initialValue = arguments.length > 1 ? undefined : null;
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

            if ((g.#mutable || isReferenceType(g.#type)) && !g.#native) {
                g.#native = newNativeGlobal(g.#type, g.#mutable, g.#value, where);
                g.#value = undefined;
            }

            return g.#native ?? g.#value;
        };
    }

    get value() {
        if (this.#native) {
            const raw = wasm.getGlobal(this.#native);

            return this.#type === 'funcref' ? funcrefToJS(raw) : raw;
        }

        return this.#value;
    }

    set value(v) {
        if (!this.#mutable) {
            throw new TypeError('WebAssembly.Global.set(): Cannot set value of an immutable global');
        }

        if (this.#type === 'funcref') {
            const { instance, index } = funcrefFromJS(v, 'WebAssembly.Global.set()');

            if (this.#native) {
                wasm.setGlobal(this.#native, instance, index);
            } else {
                this.#value = v;
            }

            return;
        }

        // Before looking at #native: converting v can run code that imports this Global.
        const value = this.#instance ? v : coerceGlobalValue(this.#type, v);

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

const MAX_TABLE_SIZE = 10000000;

class Table {
    // Where the elements are, once an instance uses the table. Until then they are in #values.
    #native = null;
    #values = [];
    #element;
    #maximum;

    // The default value makes Table.length 1, as in the JS-API.
    constructor(descriptor, value = undefined) {
        core.markUncloneable(this);

        if ((typeof descriptor !== 'object' && typeof descriptor !== 'function') || descriptor === null) {
            throw new TypeError('WebAssembly.Table(): Argument 0 must be a table descriptor');
        }

        let element = `${descriptor.element}`;

        // 'anyfunc' is the legacy name for 'funcref'
        if (element === 'anyfunc') {
            element = 'funcref';
        }

        if (!isReferenceType(element)) {
            throw new TypeError(`WebAssembly.Table(): Invalid element type '${element}'`);
        }

        const { initial } = descriptor;

        if (initial === undefined) {
            throw new TypeError('WebAssembly.Table(): Property \'initial\' is required');
        }

        const size = toUnsignedLong(initial, 'WebAssembly.Table(): Property \'initial\'');

        if (size > MAX_TABLE_SIZE) {
            throw new RangeError(`WebAssembly.Table(): Property 'initial' must be <= ${MAX_TABLE_SIZE}`);
        }

        let { maximum } = descriptor;

        if (maximum !== undefined) {
            maximum = toUnsignedLong(maximum, 'WebAssembly.Table(): Property \'maximum\'');

            if (maximum < size) {
                throw new RangeError('WebAssembly.Table(): Property \'maximum\' must be >= \'initial\'');
            }
        }

        if (element === 'funcref') {
            value ??= null;

            if (size > 0) {
                validateFuncref(value, 'WebAssembly.Table()');
            }
        }

        this.#element = element;
        this.#maximum = maximum;
        this.#append(size, value);
    }

    static {
        // Not instanceof, for the same reason as isGlobal.
        isTable = value => typeof value === 'object' && value !== null && #native in value;

        // Moves the elements to where instances can use them.
        getNativeTable = table => {
            if (!table.#native) {
                const values = table.#values;
                const native = wasm.newTable(table.#element, values.length, table.#maximum);

                // One call for equal neighbours: they are common, because of the initial value.
                for (let start = 0, end; start < values.length; start = end) {
                    end = start + 1;

                    while (end < values.length && Object.is(values[end], values[start])) {
                        end++;
                    }

                    table.#fill(native, start, end, values[start], 'WebAssembly.Table()');
                }

                table.#native = native;
                table.#values = null;
            }

            return table.#native;
        };

        bindTable = (table, native) => {
            table.#native = native;
            table.#values = null;
        };
    }

    get #size() {
        return this.#native ? wasm.tableSize(this.#native) : this.#values.length;
    }

    #append(count, value) {
        const values = this.#values;

        for (let i = values.length, end = i + count; i < end; i++) {
            values[i] = value;
        }
    }

    #fill(native, start, end, value, where) {
        if (this.#element === 'funcref') {
            const { instance, index } = funcrefFromJS(value, where);

            wasm.tableFill(native, start, end, instance, index);
        } else {
            wasm.tableFill(native, start, end, value);
        }
    }

    // The optional last argument of a method: in a table of funcref, a missing one is null,
    // but undefined is an error.
    #defaultValue(args) {
        return args.length === 0 && this.#element === 'funcref' ? null : args[0];
    }

    get length() {
        return this.#size;
    }

    // These methods convert their arguments before they look at #native: that can run code
    // which imports this table.

    get(index) {
        const i = toUnsignedLong(index, 'WebAssembly.Table.get(): Argument 0');

        if (this.#native) {
            const raw = wasm.tableGet(this.#native, i);

            return this.#element === 'funcref' ? funcrefToJS(raw) : raw;
        }

        if (i >= this.#values.length) {
            throw new RangeError('WebAssembly.Table.get(): table index out of bounds');
        }

        return this.#values[i];
    }

    set(index, ...args) {
        const i = toUnsignedLong(index, 'WebAssembly.Table.set(): Argument 0');

        if (i >= this.#size) {
            throw new RangeError('WebAssembly.Table.set(): table index out of bounds');
        }

        const value = this.#defaultValue(args);

        if (this.#native) {
            this.#fill(this.#native, i, i + 1, value, 'WebAssembly.Table.set()');

            return;
        }

        this.#values[i] = this.#element === 'funcref'
            ? validateFuncref(value, 'WebAssembly.Table.set()')
            : value;
    }

    grow(delta, ...args) {
        const count = toUnsignedLong(delta, 'WebAssembly.Table.grow(): Argument 0');
        const value = this.#defaultValue(args);

        if (this.#native) {
            if (this.#element === 'funcref') {
                const { instance, index } = funcrefFromJS(value, 'WebAssembly.Table.grow()');

                return wasm.tableGrow(this.#native, count, instance, index);
            }

            return wasm.tableGrow(this.#native, count, value);
        }

        if (this.#element === 'funcref') {
            validateFuncref(value, 'WebAssembly.Table.grow()');
        }

        const size = this.#values.length;

        if (count > Math.min(this.#maximum ?? MAX_TABLE_SIZE, MAX_TABLE_SIZE) - size) {
            throw new RangeError('WebAssembly.Table.grow(): Maximum table size exceeded');
        }

        this.#append(count, value);

        return size;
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
        // Before compiling, so that it is this error for bytes that aren't a module, too.
        checkImportObject(importObject, 'WebAssembly.instantiate()');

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
        // Before waiting for the source, which may take long or never come.
        checkImportObject(importObject, 'WebAssembly.instantiateStreaming()');

        const module = await this.compileStreaming(source);
        const instance = new Instance(module, importObject);

        return { module, instance };
    }
}


if (wasm) {
    wasm.setFuncrefFuncs(funcrefToJS, toNativeFuncref);

    Object.defineProperty(globalThis, 'WebAssembly', {
        enumerable: true,
        configurable: true,
        writable: true,
        value: new WebAssembly()
    });
}
