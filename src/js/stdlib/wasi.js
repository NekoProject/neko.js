/* global tjs */

/**
 * WASI (WebAssembly System Interface) implementation.
 * @module tjs:wasi
 */

import core from 'tjs:internal/core';
const wasm = core.wasm;

const SUPPORTED_WASI_VERSIONS = [ 'wasi_unstable', 'wasi_snapshot_preview1' ];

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

export class WASI {
    #started = false;
    // Has the memory, the options and the open files for the functions that JS calls.
    #nativeInstance;
    #options;
    #version;
    #wasiImport = {};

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
            returnOnExit,
            // What the last proc_exit() was called with, whether JS caught its error or not.
            exitCode: 0
        };

        for (let index = 0; index < functionNames.length; index++) {
            const name = functionNames[index];
            const fn = {
                [name]: (...args) => core.callWasiFunction(this.#nativeInstance, index, args)
            }[name];

            core.wasiFunctions.set(fn, { options: this.#options, name });
            this.#wasiImport[name] = fn;
        }
    }

    get wasiImport() {
        return this.#wasiImport;
    }

    getImportObject() {
        return { [this.#version]: this.#wasiImport };
    }

    // Lets JS call the functions. Throws if start() and initialize() cannot run this instance.
    #bind(instance) {
        const found = core.getWasmInstance(instance);

        // As in Node.js, one without any WASI function needs nothing from us.
        if (!found || (found.wasiOptions.length > 0 && !found.wasiOptions.includes(this.#options))) {
            throw new Error('WASI was not bound to this instance; ' +
                'pass wasi.getImportObject() or wasi.wasiImport to WebAssembly.Instance');
        }

        // As Node.js requires. WAMR itself doesn't need the name.
        if (!(instance.exports.memory instanceof WebAssembly.Memory)) {
            throw new TypeError('WASI module does not export a memory with the name "memory"');
        }

        // The functions that WAMR has linked and those that JS calls have to share their files.
        this.#nativeInstance = found.wasiOptions[0] === this.#options
            ? found.instance
            : core.newWasiInstance(found.instance, this.#options);
        this.#started = true;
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

        this.#bind(instance);

        // The error can also be from a proc_exit() of another WASI object.
        let exited = this.#options;

        try {
            _start();
        } catch (e) {
            exited = core.wasiExits.get(e);

            if (!exited) {
                throw e;
            }
        }

        if (this.#options.returnOnExit) {
            return exited.exitCode;
        }

        tjs.exit(exited.exitCode);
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

        this.#bind(instance);
        _initialize?.();
    }
}

export default WASI;
