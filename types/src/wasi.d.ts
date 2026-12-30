/// <reference lib="dom" />

/**
 * WASI (WebAssembly System Interface) implementation.
 *
 * Run WebAssembly modules that use the WASI interface for system access
 * such as filesystem operations, environment variables, and command-line arguments.
 *
 * ```js
 * import { WASI } from 'neko:wasi';
 *
 * const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
 * const { instance } = await WebAssembly.instantiate(
 *     await neko.readFile('module.wasm'),
 *     wasi.getImportObject(),
 * );
 * wasi.start(instance);
 * ```
 *
 * A module without `_start` is a reactor, whose exports you call yourself. Call
 * {@link WASI.initialize} before them:
 *
 * ```js
 * wasi.initialize(instance);
 * instance.exports.myFunction();
 * ```
 *
 * @module neko:wasi
 */

declare module 'neko:wasi' {
    export type WASIVersion = 'wasi_unstable' | 'wasi_snapshot_preview1';

    export interface WASIOptions {
        /** Required. The WASI version to use. */
        version: WASIVersion;
        /** Command line arguments. */
        args?: string[];
        /** Environment variables as key-value pairs. */
        env?: Record<string, string>;
        /** Pre-opened directories mapping guest paths to host paths. */
        preopens?: Record<string, string>;
        /**
         * By default, when the WASI application calls `proc_exit()`,
         * {@link WASI.start} returns the exit code rather than terminating the
         * process. If you called another function of the module, that throws a
         * `WebAssembly.RuntimeError`.
         *
         * Set to `false` to make the process exit with that code instead, as
         * {@link neko.exit} does, whichever function you called. In a Worker,
         * only the Worker ends.
         * @default true
         */
        returnOnExit?: boolean;
        /**
         * The file descriptor used as standard input in the WASI application.
         * On Windows this must be a regular file or standard-stream fd; sockets
         * and pipes are not supported.
         * @default 0
         */
        stdin?: number;
        /**
         * The file descriptor used as standard output in the WASI application.
         * On Windows this must be a regular file or standard-stream fd; sockets
         * and pipes are not supported.
         * @default 1
         */
        stdout?: number;
        /**
         * The file descriptor used as standard error in the WASI application.
         * On Windows this must be a regular file or standard-stream fd; sockets
         * and pipes are not supported.
         * @default 2
         */
        stderr?: number;
    }

    export class WASI {
        constructor(options: WASIOptions);

        /**
         * The WASI functions by name, for the import object of `WebAssembly.Instance`. A
         * module gets only the functions that you pass, so you can leave some out or replace
         * them:
         *
         * ```js
         * const { path_open, ...wasiImport } = wasi.wasiImport;
         *
         * wasiImport.fd_write = myFunction;
         * ```
         *
         * If the module imports a function that is not there, its instantiation throws a
         * `LinkError`.
         *
         * Only WebAssembly instances can call these functions, and an instance can only use
         * those of one `WASI` object. Any other call throws an `Error`.
         */
        readonly wasiImport: Record<string, Function>;

        /**
         * Returns an import object with {@link WASI.wasiImport} under the name of the
         * {@link WASIOptions.version}. The module has to import that name, otherwise its
         * instantiation throws a `TypeError`.
         */
        getImportObject(): Record<string, Record<string, Function>>;

        /**
         * Start the WASI instance, running its `_start` export.
         *
         * Returns the exit code passed to `proc_exit()` (or `0` on a clean
         * return). When `returnOnExit` is `false`, the process is terminated
         * with that code and this function does not return.
         *
         * If `_start` calls a JS function that calls the module again,
         * `proc_exit()` throws a `WebAssembly.RuntimeError` there. Let it pass,
         * and this function returns the exit code. If you catch it, the module
         * goes on after the call of your function.
         *
         * Throws a `WebAssembly.RuntimeError` if the module traps. Throws a
         * `TypeError` if the module has no `_start`, also exports `_initialize`,
         * or does not export its memory as `memory`. Throws an `Error` if the
         * instance uses functions of another `WASI` object.
         */
        start(instance: WebAssembly.Instance): number;

        /**
         * Initialize a reactor, by running its `_initialize` export if it has one. The
         * module may rely on this, for example for the constructors of a C++ program, so
         * call it before any other export.
         *
         * Throws a `TypeError` if the module exports `_start`, or does not export its
         * memory as `memory`. Throws an `Error` if the instance uses functions of another
         * `WASI` object. A `WASI` object can start or initialize only one instance.
         */
        initialize(instance: WebAssembly.Instance): void;
    }

    export default WASI;
}
