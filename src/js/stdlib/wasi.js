/* global tjs */

/**
 * WASI (WebAssembly System Interface) implementation.
 * @module tjs:wasi
 */

import core from 'tjs:internal/core';
const wasm = core.wasm;

const SUPPORTED_WASI_VERSIONS = [ 'wasi_unstable', 'wasi_snapshot_preview1' ];

// Hand-off key between this module and the WebAssembly.Instance polyfill, which
// live in separate bundles. A global-registry symbol lets both sides obtain the
// same key without a shared import. The value behind it is only a pair of thin
// invoker closures; the real logic stays in the #private methods they call.
const kWasiHooks = Symbol.for('tjs.wasi.hooks');

const functionNames = wasm.getWasiFunctionNames();

function validateFd(value, name) {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new TypeError(`options.${name} must be a non-negative integer file descriptor`);
    }

    return value;
}

// Stands for a function that WAMR implements, which needs the instance that calls it.
function newWasiFunction(name) {
    return {
        [name]() {
            throw new Error(`${name}() can only be called by a WebAssembly instance ` +
                'that has all its WASI functions from the same WASI object');
        }
    }[name];
}

export class WASI {
    #started = false;
    #options;
    #version;
    // The native instance of every WebAssembly.Instance that was created with our imports.
    #nativeInstances = new WeakMap();
    #wasiImport;

    constructor(options = {}) {
        core.markUncloneable(this);

        if (options === null || typeof options !== 'object') {
            throw new TypeError('options must be an object');
        }

        // Validate and store version (required)
        const version = options.version;

        if (version === undefined) {
            throw new TypeError(
                `options.version is required. Supported versions: ${SUPPORTED_WASI_VERSIONS.join(', ')}`);
        }

        if (!SUPPORTED_WASI_VERSIONS.includes(version)) {
            throw new TypeError(
                `Unsupported WASI version "${version}". Supported versions: ${SUPPORTED_WASI_VERSIONS.join(', ')}`);
        }

        this.#version = version;

        const returnOnExit = options.returnOnExit ?? true;

        if (typeof returnOnExit !== 'boolean') {
            throw new TypeError('options.returnOnExit must be a boolean');
        }

        this.#options = {
            ...JSON.parse(JSON.stringify({
                args: options.args ?? [],
                env: options.env ?? {},
                preopens: options.preopens ?? {}
            })),
            stdin: validateFd(options.stdin, 'stdin'),
            stdout: validateFd(options.stdout, 'stdout'),
            stderr: validateFd(options.stderr, 'stderr'),
            returnOnExit
        };

        // What the polyfill uses to read our #private options and to drive postInstantiate.
        const hooks = Object.freeze({
            getOptions: () => this.#options,
            postInstantiate: (instance, nativeInstance) => this.#postInstantiate(instance, nativeInstance),
        });

        // The hooks are also here for start() of a module that imports none of the functions.
        this.#wasiImport = { [kWasiHooks]: hooks };

        for (const name of functionNames) {
            const fn = newWasiFunction(name);

            core.wasiFunctions.set(fn, { hooks, name });
            this.#wasiImport[name] = fn;
        }
    }

    get wasiImport() {
        return this.#wasiImport;
    }

    // Called after instantiation; stores the raw instance handle so start()
    // can drive _start() natively.
    #postInstantiate(instance, nativeInstance) {
        this.#nativeInstances.set(instance, nativeInstance);
    }

    getImportObject() {
        return { [this.#version]: this.#wasiImport };
    }

    // Returns the native instance. Throws if start() and initialize() cannot run this one.
    #checkInstance(instance) {
        const nativeInstance = this.#nativeInstances.get(instance);

        if (!nativeInstance) {
            throw new Error('WASI was not bound to this instance; ' +
                'pass wasi.getImportObject() or wasi.wasiImport to WebAssembly.Instance');
        }

        // As Node.js requires. WAMR itself doesn't need the name.
        if (!(instance.exports.memory instanceof WebAssembly.Memory)) {
            throw new TypeError('WASI module does not export a memory with the name "memory"');
        }

        return nativeInstance;
    }

    start(instance) {
        if (this.#started) {
            throw new Error('WASI instance has already started');
        }

        const { _start, _initialize } = instance.exports;

        if (typeof _start !== 'function') {
            throw new TypeError('WASI entrypoint not found');
        }

        if (_initialize !== undefined) {
            throw new TypeError('WASI module exports both _start and _initialize');
        }

        const nativeInstance = this.#checkInstance(instance);

        this.#started = true;

        const code = wasm.runWasiStart(nativeInstance);

        if (this.#options.returnOnExit) {
            return code;
        }

        tjs.exit(code);
    }

    initialize(instance) {
        if (this.#started) {
            throw new Error('WASI instance has already started');
        }

        const { _start, _initialize } = instance.exports;

        if (_start !== undefined) {
            throw new TypeError('WASI module exports _start, so it needs start()');
        }

        if (_initialize !== undefined && typeof _initialize !== 'function') {
            throw new TypeError('WASI module exports _initialize, but it is not a function');
        }

        this.#checkInstance(instance);
        this.#started = true;
        _initialize?.();
    }
}

export default WASI;
