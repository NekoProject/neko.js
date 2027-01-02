/// <reference lib="dom" />
/// <reference lib="esnext.disposable" />

/**
 * The main neko.js APIs are exposed as a single `neko` global object.
 *
 * ```js
 * // Read a file
 * const data = await neko.readFile('hello.txt');
 * console.log(new TextDecoder().decode(data));
 *
 * // Start an HTTP server
 * const server = neko.serve({
 *     fetch: () => new Response('Hello!'),
 *     port: 3000,
 * });
 * ```
 *
 * @module global
 */

declare global {
    /**
    * The main global where neko.js APIs are exposed.
    */
    namespace neko {
        /**
        * Array with the arguments passed to the binary.
        *
        * @category System
        */
        const args: readonly string[];

        /**
        * @category Process
        */
        type Signal = 'SIGHUP' | 'SIGINT' | 'SIGQUIT' | 'SIGILL' | 'SIGTRAP'
        | 'SIGABRT' | 'SIGBUS' | 'SIGFPE' | 'SIGKILL' | 'SIGUSR1' | 'SIGSEGV'
        | 'SIGUSR2' | 'SIGPIPE' | 'SIGALRM' | 'SIGTERM' | 'SIGSTKFLT'
        | 'SIGCHLD' | 'SIGCONT' | 'SIGSTOP' | 'SIGTSTP' | 'SIGTTIN' | 'SIGTTOU'
        | 'SIGURG' | 'SIGXCPU' | 'SIGXFSZ' | 'SIGVTALRM' | 'SIGPROF' | 'SIGWINCH'
        | 'SIGPOLL' | 'SIGPWR' | 'SIGSYS';

        /**
        * Signal listener function.
        *
        * @category Process
        */
        type SignalListener = () => void;

        /**
        * Registers a listener for the given signal.
        *
        * ```js
        * neko.addSignalListener('SIGINT', handleSigint);
        * ```
        *
        * @category Process
        * @param sig Which signal to register a listener for.
        * @param listener Listener function.
        */
        function addSignalListener(sig: Signal, listener: SignalListener): void;

        /**
        * Un-registers a listener for the given signal.
        *
        * ```js
        * neko.removeSignalListener('SIGINT', handleSigint);
        * ```
        *
        * @category Process
        * @param sig Which signal to un-register a listener for.
        * @param listener Listener function.
        */
        function removeSignalListener(sig: Signal, listener: SignalListener): void;

        /**
        * Send a signal to a process.
        *
        * @category Process
        * @param pid The pid of the process to send a signal to.
        * @param sig The name of the signal to send. Defaults to "SIGTERM".
        */
        function kill(pid: number, sig?: Signal): void;

        /**
        * @category Engine
        */
        type CompiledCode = unknown;

        /**
        * @namespace
        * @category Engine
        */
        const engine : {
            /**
             * Compiles the provided code into bytecode ready to be evaluated or serialized.
             *
             * @param code The code to be compiled.
             * @param moduleName Name of the module, which its relative imports resolve against.
             * It can't start with `tjs:`, which is reserved for builtin modules.
             * @returns The compiled code.
             */
            compile: (code: Uint8Array, moduleName?: string) => CompiledCode;

            /**
             * Serializes the compiled code into something that can be easily written to a file.
             *
             * Throws a `TypeError` for built-in objects that it can't write, such as a `Blob`.
             *
             * @param compiledCode The compiled code that needs to be serialized.
             * @returns Serialized bytecode.
             */
            serialize: (compiledCode: CompiledCode) => NonSharedUint8Array;

            /**
             * Deserializes the given bytecode.
             *
             * @param bytes The serialized bytecode.
             * @returns The de-serialized code.
             */
            deserialize: (bytes: Uint8Array) => CompiledCode;

            /**
             * Executes the given compiled code.
             *
             * @param code Pre-compiled code that needs to be executed.
             * @returns A `Promise` resolving to the value returned by the code, if any.
             */
            evalBytecode: (code: CompiledCode) => Promise<unknown>;

            /**
            * Management for the garbage collection.
            */
            readonly gc: {
                /**
                 * Force garbage collection now.
                 */
                run: () => void;

                /**
                 * Enables / disables automatic garbage collection.
                 */
                enabled: boolean;

                /**
                 * Sets / gets the threshold (in bytes) for automatic garbage collection.
                 */
                threshold: number;
            }

            /**
            * Versions of all included libraries and neko.js itself.
            */
            readonly versions: {
                readonly quickjs: string;
                readonly neko: string;
                /** Same value as `neko`, kept for txiki.js programs. */
                readonly tjs: string;
                readonly uv: string;
                readonly lws: string;
                readonly wamr: string;
                readonly sqlite3: string;
                readonly mimalloc?: number;
            };

            /**
            * Build-time feature flags reflecting the CMake options the binary
            * was compiled with. `wasm` corresponds to `BUILD_WITH_WASM` (the
            * `WebAssembly` global and `neko:wasi`), `sqlite` to
            * `BUILD_WITH_SQLITE` (the `neko:sqlite` module and persistent
            * `localStorage`) and `ffi` to `BUILD_WITH_FFI` (the `neko:ffi`
            * module).
            */
            readonly features: {
                readonly wasm: boolean;
                readonly sqlite: boolean;
                readonly ffi: boolean;
            };
        }

        /**
        * The neko.js version.
        *
        * @category System
        */
        const version: string;

        /**
        * Full path to the neko.js running executable.
        *
        * @category System
        */
        const exePath: string;

        /**
        * Object containing environment variables.
        * Setting and deleting properties on this object causes
        * environment variables to be set / deleted.
        *
        * @category System
        */
        type Environment = { [index: string]: string };

        /**
        * System environment variables.
        *
        * @category System
        */
        const env: Environment;

        /**
        * Current system host name.
        *
        * @category System
        */
        const hostName: string;

        /**
        * Exit the current running program.
        *
        * In a Worker, only the Worker ends: the program goes on, and `code` is
        * ignored. Messages posted before are still delivered.
        *
        * @category Process
        * @param code Program exit code.
        */
        function exit(code: number): never;

        /**
        * Changes the current working directory.
        *
        * @category System
        */
        function chdir(dir: string): void;

        /**
        * Current working directory.
        *
        * @category System
        */
        const cwd: string;

        /**
        * Result type for {@link lookup}.
        *
        * @category Networking
        */
        interface Addr {
            /** Address family of `ip`: `4` for IPv4, `6` for IPv6. */
            family: 4 | 6;
            /** The resolved IP address as a string. */
            ip: string;
        }

        /**
        * @category Networking
        */
        interface LookupOptions {
            /**
             * Resolve only addresses of this family: `4` for IPv4, `6` for IPv6, `0` for either (default).
             */
            family?: 0 | 4 | 6;

            /**
             * If set to `true` returns all the results, it just returns the first one otherwise (default).
             */
            all?: boolean;
        }

        /**
        * Basic DNS resolution using [getaddrinfo(3)](https://man7.org/linux/man-pages/man3/getaddrinfo.3.html).
        * Resolves to the first result, unless `all` is `true`.
        *
        * @category Networking
        * @param host Hostname to be looked up.
        * @param options Criteria for selecting the results.
        */
        function lookup(host: string, options?: LookupOptions & { all?: false }): Promise<Addr>;

        /**
        * Resolves to every result, because `all` is `true`.
        *
        * @category Networking
        * @param host Hostname to be looked up.
        * @param options Criteria for selecting the results.
        */
        function lookup(host: string, options: LookupOptions & { all: true }): Promise<Addr[]>;

        /**
        * When the value of `all` is only known at run time, check the result with `Array.isArray()`.
        *
        * @category Networking
        * @param host Hostname to be looked up.
        * @param options Criteria for selecting the results.
        */
        function lookup(host: string, options?: LookupOptions): Promise<Addr | Addr[]>;

        /**
        * Error type. It mostly encapsulates the libuv errors.
        *
        * @category Utilities
        */
        class Error {

            constructor(errno: number);

            /**
            * The system error code as a string. For example `EPERM`.
            */
            code: string;

            /**
            * The error string representation in the form `code: description`.
            */
            message: string;
        }

        /**
        * Returns the canonicalized absolute pathname.
        *
        * @category Filesystem
        * @param path Path to convert.
        */
        function realPath(path: string): Promise<string>;

        /**
        * Renames the given path.
        *
        * @category Filesystem
        * @param path Current path.
        * @param newPath New desired path name.
        */
        function rename(path: string, newPath: string): Promise<void>;

        /**
        * Create a unique temporary directory. The given template must end in XXXXXX, and the Xs will
        * be replaced to provide a unique directory name.
        *
        * ```js
        * const tmpDir = await neko.makeTempDir('tmpDirXXXXXX');
        * ```
        *
        * @category Filesystem
        * @param template Template for the directory.
        */
        function makeTempDir(template: string): Promise<string>;

        /**
        * Create a unique temporary file. The given template must end in XXXXXX, and the Xs will
        * be replaced to provide a unique file name. The returned object is an open file handle.
        *
        * @category Filesystem
        * @param template Template for the file name.
        */
        function makeTempFile(template: string): Promise<FileHandle>;

        /**
        * @category Filesystem
        */
        interface FileHandle extends AsyncDisposable {
            /**
            * Reads data into the given buffer at the given file offset. Returns
            * the amount of read data or null for EOF.
            *
            * @param buffer Buffer to read data into.
            * @param offset Offset in the file to read from.
            */
            read(buffer: Uint8Array, offset?: number): Promise<number|null>;

            /**
            * Writes data from the given buffer at the given file offset. Returns
            * the amount of data written, which can be less than the size of the
            * buffer, for example when the disk is nearly full. The `writable`
            * stream and {@link writeFile} write all of it or reject.
            *
            * @param buffer Buffer to write.
            * @param offset Offset in the file to write to.
            */
            write(buffer: Uint8Array, offset?: number): Promise<number>;

            /**
            * Closes the file. Idempotent: closing an already-closed handle
            * resolves successfully.
            *
            * Waits for the operations still in flight on the handle, such as a
            * `write()` that was not awaited.
            *
            * Aliased as `Symbol.asyncDispose`, so
            * `await using f = await neko.open(...)` closes the handle at scope
            * exit.
            */
            close(): Promise<void>;

            /**
            * Get the file status information.
            * See [stat(2)](https://man7.org/linux/man-pages/man2/lstat.2.html)
            */
            stat(): Promise<StatResult>;

            /**
            * Truncates the file to the given length.
            *
            * @param offset Length to truncate the file to.
            */
            truncate(offset?: number): Promise<void>;

            /**
            * See [fdatasync(2)](https://man7.org/linux/man-pages/man2/fdatasync.2.html)
            */
            datasync(): Promise<void>;

            /**
            * See [fsync(2)](https://man7.org/linux/man-pages/man2/fdatasync.2.html)
            */
            sync(): Promise<void>;

            /**
            * Change permissions of the file.
            * See [fchmod(2)](https://man7.org/linux/man-pages/man2/fchmod.2.html)
            *
            * @param mode The file mode consisting of permission, suid, sgid, and sticky bits.
            */
            chmod(mode: number): Promise<void>;

            /**
             * Change the access and modification time of the file.
             * See [futimes(2)](https://man7.org/linux/man-pages/man2/futimes.2.html)
             *
             * @param atime The new file access time.
             * @param mtime The new file modification time.
             */
            utime(atime: Date, mtime: Date): Promise<void>;

            /**
            * The file path.
            */
            path: string;

            readable: ReadableStream<NonSharedUint8Array>;
            writable: WritableStream<Uint8Array>;
        }

        /**
        * @category Filesystem
        */
        interface StatResult {
            dev: number;
            mode: number;
            nlink: number;
            uid: number;
            gid: number;
            rdev: number;
            ino: number;
            size: number;
            blksize: number;
            blocks: number;
            atim: Date;
            mtim: Date;
            ctim: Date;
            birthtim: Date;
            isBlockDevice: boolean;
            isCharacterDevice: boolean;
            isDirectory: boolean;
            isFIFO: boolean;
            isFile: boolean;
            isSocket: boolean;
            isSymbolicLink: boolean;
        }

        /**
        * Gets file status information.
        * See [stat(2)](https://man7.org/linux/man-pages/man2/stat.2.html)
        *
        * @category Filesystem
        * @param path Path to the file.
        */
        function stat(path: string): Promise<StatResult>;

        /**
        * Gets file status information. If the path is a link it returns information
        * about the link itself.
        * See [stat(2)](https://man7.org/linux/man-pages/man2/stat.2.html)
        *
        * @category Filesystem
        * @param path Path to the file.
        */
        function lstat(path: string): Promise<StatResult>;

        /**
        * @category Filesystem
        */
        interface StatFsResult {
            type: number;
            bsize: number;
            blocks: number;
            bfree: number;
            bavail: number;
            files: number;
            ffree: number;
        }

        /**
        * Get file-system statistics.
        * See [statfs(2)](https://man7.org/linux/man-pages/man2/statfs.2.html)
        *
        * @category Filesystem
        * @param path Path to the mount point.
        */
        function statFs(path: string): Promise<StatFsResult>;

        /**
        * Change permissions of a file.
        * See [chmod(2)](https://man7.org/linux/man-pages/man2/chmod.2.html)
        *
        * @category Filesystem
        * @param path Path to the file.
        * @param mode The file mode consisting of permission, suid, sgid, and sticky bits.
        */
        function chmod(path: string, mode: number): Promise<void>;

        /**
        * Change the ownership of a file.
        * See [chown(2)](https://man7.org/linux/man-pages/man2/chown.2.html)
        *
        * @category Filesystem
        * @param path Path to the file.
        * @param owner The uid to change the file's owner to.
        * @param group The gid to change the file's group to.
        */
        function chown(path: string, owner: number, group: number): Promise<void>;

        /**
        * Change the ownership of a file. If the path is a link it changes
        * the ownership of the link itself.
        * See [lchown(2)](https://man7.org/linux/man-pages/man2/lchown.2.html)
        *
        * @category Filesystem
        * @param path Path to the file.
        * @param owner The uid to change the file's owner to.
        * @param group The gid to change the file's group to.
        */
        function lchown(path: string, owner: number, group: number): Promise<void>;

        /**
         * Change the access and modification time of a file.
         * See [futimes(2)](https://man7.org/linux/man-pages/man2/futimes.2.html)
         *
         * @category Filesystem
         * @param path Path to the file.
         * @param atime The new file access time.
         * @param mtime The new file modification time.
         */
        function utime(path: string, atime: Date, mtime: Date): Promise<void>;

        /**
         * Change the access and modification time of a file. If the path is a link it changes
        * the ownership of the link itself.
         * See [futimes(2)](https://man7.org/linux/man-pages/man2/futimes.2.html)
         *
         * @category Filesystem
         * @param path Path to the file.
         * @param atime The new file access time.
         * @param mtime The new file modification time.
         */
        function lutime(path: string, atime: Date, mtime: Date): Promise<void>;

        /**
        * Opens the file at the given path. Opening flags:
        *
        *   - r: open for reading
        *   - w: open for writing, truncating the file if it exists
        *   - x: only together with w or a, as in wx: create the file, will fail if it exists
        *   - a: open for writing, appending at the end if the file exists
        *   - +: open for updating (reading and writing)
        *
        * ```js
        * const f = await neko.open('file.txt', 'r');
        * ```
        *
        * @category Filesystem
        * @param path The path to the file to be opened.
        * @param flags Flags with which to open the file.
        * @param mode File mode bits applied if the file is created. Defaults to `0o666`.
        */
        function open(path: string, flags: string, mode?: number): Promise<FileHandle>;

        /**
        * @category Filesystem
        */
        interface MakeDirOptions {
            /** The file mode for the new directory. Defaults to `0o777`. */
            mode?: number;
            /** Whether the directories will be created recursively or not. Default to `false`. */
            recursive?: boolean;
        }

        /**
        * Create a directory at the given path.
        *
        * @category Filesystem
        * @param path The path to of the directory to be created.
        * @param options Options for making the directory.
        */
        function makeDir(path: string, options?: MakeDirOptions): Promise<void>;

        /**
        * Copies the source file into the target.
        *
        * @category Filesystem
        * @param path Source path.
        * @param newPath Target path.
        */
        function copyFile(path: string, newPath: string): Promise<void>;

        /**
        * @category Filesystem
        */
        interface DirEnt {
            name: string;
            isBlockDevice: boolean;
            isCharacterDevice: boolean;
            isDirectory: boolean;
            isFIFO: boolean;
            isFile: boolean;
            isSocket: boolean;
            isSymbolicLink: boolean;
        }

        /**
        * Directory entries can be obtained through asynchronous iteration:
        *
        * ```js
        * const dirIter = await neko.readDir('.');
        * for await (const item of dirIter) {
        *     console.log(item.name);
        * }
        * ```
        *
        * A handle goes through the directory once: after the last entry, another
        * loop over it gets nothing. The loop does not close the handle.
        *
        * @category Filesystem
        */
        interface DirHandle extends AsyncIterableIterator<DirEnt>, AsyncDisposable {

            /**
            * Closes the directory handle. Idempotent: closing an already-closed
            * handle resolves successfully.
            *
            * Waits for a `next()` still in flight.
            *
            * Aliased as `Symbol.asyncDispose`, so
            * `await using d = await neko.readDir(...)` closes the handle at
            * scope exit.
            */
            close(): Promise<void>;

            /**
            * Path of the directory.
            */
            path: string;
        }

        /**
        * Open the directory at the given path in order to navigate its content.
        * See [readdir(3)](https://man7.org/linux/man-pages/man3/readdir.3.html)
        *
        * @category Filesystem
        * @param path Path to the directory.
        */
        function readDir(path: string): Promise<DirHandle>;

        /**
        * Reads the value of a symbolic link.
        * See [readlink(2)](https://man7.org/linux/man-pages/man2/readlink.2.html)
        *
        * @category Filesystem
        * @param path File path.
        */
        function readLink(path: string): Promise<string>;

        // TypeScript before 5.7 rejects `Uint8Array<ArrayBuffer>`. slice() returns
        // that type since 5.7, and a plain `Uint8Array` before.
        /**
        * A `Uint8Array` whose `buffer` is an `ArrayBuffer`, never a
        * `SharedArrayBuffer`. TypeScript only accepts this kind for `Response`,
        * `Blob` and other Web APIs.
        *
        * @category Utilities
        */
        type NonSharedUint8Array = ReturnType<Uint8Array['slice']>;

        /**
        * Reads the entire contents of a file.
        *
        * @category Filesystem
        * @param path File path.
        */
        function readFile(path: string): Promise<NonSharedUint8Array>;

        /**
        * @category Filesystem
        */
        interface WriteFileOptions {
            /** File mode (permissions) to set when creating the file. Defaults to `0o644`. */
            mode?: number;
        }

        /**
        * Writes data to a file, replacing the file if it already exists.
        *
        * Rejects if not all of the data could be written, for example because the
        * disk is full. The part that was written stays in the file.
        *
        * @category Filesystem
        * @param path File path.
        * @param data Data to write. Strings are encoded as UTF-8.
        * @param options Optional settings.
        */
        function writeFile(path: string, data: string | Uint8Array, options?: WriteFileOptions): Promise<void>;

        /**
        * @category Filesystem
        */
        interface RemoveOptions {
            /** Amount of times to retry the operation in case it fails. Defaults to 0. */
            maxRetries?: number;
            /** Time (in milliseconds) to wait between retries. Defaults to 100. */
            retryDelay?: number;
        }

        /**
         * Recursively delete files and directories at the given path.
         * Equivalent to POSIX "rm -rf".
         *
         * A symbolic link is deleted itself. What it points to stays.
         *
         * @category Filesystem
         * @param path Path to be removed.
         */
        function remove(path: string, options?: RemoveOptions): Promise<void>;

        /**
         * Create a hard file link.
         * See [link(2)](https://man7.org/linux/man-pages/man2/link.2.html)
         *
         * @category Filesystem
         * @param path Source file path.
         * @param newPath Target file path.
         */
        function link(path: string, newPath: string): Promise<void>;

        /**
        * @category Filesystem
        */
        interface SymlinkOptions {
            /** Type of symbolic link to create. Applies to Windows only. */
            type?: 'file' | 'directory' | 'junction';
        }

        /**
         * Create a symbolic link.
         * See [symlink(2)](https://man7.org/linux/man-pages/man2/symlink.2.html)
         *
         * @category Filesystem
         * @param path Source file path.
         * @param newPath Target file path.
         * @param options Options for specifying the type (Windows only).
         */
        function symlink(path: string, newPath: string, options?: SymlinkOptions): Promise<void>;

        /**
        * File watch event handler function.
        *
        * @category Filesystem
        */
        type WatchEventHandler = (filename: string, event: 'change' | 'rename') => void;

        /**
        * @category Filesystem
        */
        interface FileWatcher extends Disposable {
            /**
            * Closes the watcher.
            *
            * Aliased as `Symbol.dispose`, so `using w = neko.watch(...)` closes
            * the watcher at scope exit.
            */
            close(): void;

            /**
            * Path which is currently being watched.
            */
            path: string;
        }

        /**
        * Watches the given path for changes.
        *
        * @category Filesystem
        * @param path The path to watch.
        * @param handler Function to be called when an event occurs.
        */
        function watch(path: string, handler: WatchEventHandler): FileWatcher;

        /**
        * The current user's home directory.
        *
        * @category System
        */
        const homeDir: string;

        /**
        * The path to the current temporary directory.
        *
        * @category System
        */
        const tmpDir: string;

        /**
        * @category System
        */
        type StdioType = 'tty' | 'pipe' | 'file';

        /**
        * @category System
        */
        interface StdioInputStream extends ReadableStream<NonSharedUint8Array> {
            isTerminal: boolean;
            type: StdioType;
            setRawMode(enable: boolean): void;
        }

        /**
        * @category System
        */
        interface StdioOutputStream extends WritableStream<Uint8Array> {
            isTerminal: boolean;
            type: StdioType;
            height: number;
            width: number;
        }

        /**
        * Object providing access to standard input.
        *
        * @category System
        */
        const stdin: StdioInputStream;

        /**
        * Object providing access to standard output.
        *
        * @category System
        */
        const stdout: StdioOutputStream;

        /**
        * Object providing access to standard error.
        *
        * @category System
        */
        const stderr: StdioOutputStream;

        /**
        * @category Process
        */
        interface ProcessStatus {
            exit_status: number;
            /**
            * The signal that terminated the process, or `null` if it exited. A signal
            * without a name, such as a real-time signal, is `SIG` and its number.
            */
            term_signal: Signal|`SIG${number}`|null;
        }

        /**
        * @category Process
        */
        interface ProcessReadableStream extends ReadableStream<NonSharedUint8Array> {
            arrayBuffer(): Promise<ArrayBuffer>;
            bytes(): Promise<NonSharedUint8Array>;
            text(): Promise<string>;
        }

        /**
        * @category Process
        */
        interface Process extends AsyncDisposable {
            kill(signal?: Signal): void;
            /**
            * Resolves once the subprocess has exited.
            *
            * The interface is also async-disposable: at the end of an
            * `await using p = neko.spawn(...)` scope, `SIGTERM` is sent (best
            * effort) and {@link wait} is awaited.
            */
            wait(): Promise<ProcessStatus>;
            pid: number;
            stdin: WritableStream<Uint8Array> | null;
            stdout: ProcessReadableStream | null;
            stderr: ProcessReadableStream | null;
        }

        /**
        * @category Process
        */
        type ProcessStdio = 'inherit' | 'pipe' | 'ignore';

        /**
        * @category Process
        */
        interface ProcessOptions {
            env?: Environment;
            cwd?: string;
            uid?: number;
            gid?: number;
            stdin?: ProcessStdio;
            stdout?: ProcessStdio;
            stderr?: ProcessStdio;
            /**
            * Pass the arguments to the program without quoting or escaping them, joined with spaces.
            * Applies to Windows only; ignored on other platforms. Defaults to false.
            *
            * `cmd.exe` needs this to run a command line that contains double quotes. Never put
            * untrusted input in such a command line.
            */
            windowsVerbatimArguments?: boolean;
        }

        /**
        * Spawn a child process.
        *
        * On Windows, this throws an `EINVAL` error if the program is a `.bat` or `.cmd` file, such as
        * `npm.cmd`. Windows runs these with `cmd.exe`, which would run commands contained in the
        * arguments. To run one anyway, start `cmd.exe` with
        * {@link ProcessOptions.windowsVerbatimArguments}.
        *
        * @category Process
        * @param args Command line arguments for the new process.
        * @param options Extra options.
        */
        function spawn(args: string | string[], options?: ProcessOptions): Process;

        /**
        * Replace the current process image with a new process image.
        * This function does not return if successful.
        *
        * See [execvp(3)](https://man7.org/linux/man-pages/man3/execvp.3.html)
        *
        * @category Process
        * @param args Command argument list for the new process image.
        */
        function exec(args: string | string[]): void;

        /**
        * @category Networking
        */
        type Transport = 'tcp' | 'udp' | 'pipe';

        /**
        * @category Networking
        */
        interface ConnectOptions {
            /** Disable Nagle's algorithm (sets `TCP_NODELAY`). */
            noDelay?: boolean;
            /** TCP keep-alive idle delay, in seconds. Enables keep-alive when set. */
            keepAliveDelay?: number;
            /** Force the address family used to resolve `host`. */
            dnsQueryType?: 'ipv4' | 'ipv6';
            /** Local address and port to bind before connecting. */
            bindAddr?: { ip: string; port: number };
            /** Restrict an `AF_INET6` socket to IPv6 only. Only has an effect together with `bindAddr`. */
            ipv6Only?: boolean;
        }

        /**
        * @category Networking
        */
        interface TLSConnectOptions extends ConnectOptions {
            /** Server Name Indication hostname. Defaults to the host argument. */
            sni?: string;
            /** ALPN protocol list to negotiate. */
            alpn?: string[];
            /**
             * PEM-encoded CA certificate(s) to trust. Defaults to the ones `fetch()` trusts: the embedded
             * Mozilla CA bundle and, on macOS and Windows, the CAs installed in the system, unless `--tls-ca`
             * or an environment variable changes that.
             */
            ca?: string | ArrayBufferView | Array<string | ArrayBufferView>;
            /** PEM-encoded client certificate for mutual TLS. */
            cert?: string;
            /** PEM-encoded client private key for mutual TLS. */
            key?: string;
            /** Whether to verify the server's certificate. Defaults to true. */
            verifyPeer?: boolean;
        }

        /**
        * Creates a connection to the target host + port over the selected transport.
        * Returns the appropriate Direct Sockets object.
        *
        * @category Networking
        * @param transport Type of transport for the connection.
        * @param host Hostname for the connection. Basic lookup using {@link lookup} will be performed.
        * @param port Destination port (where applicable).
        * @param options Extra connection options.
        */
        function connect(transport: 'tcp', host: string, port: number, options?: ConnectOptions): Promise<TCPSocket>;
        function connect(transport: 'tls', host: string, port: number, options?: TLSConnectOptions): Promise<TLSSocket>;
        function connect(transport: 'pipe', host: string): Promise<PipeSocket>;
        function connect(transport: 'udp', host: string, port: number, options?: ConnectOptions): Promise<UDPSocket>;

        /**
        * @category Networking
        */
        interface ListenOptions {
            /** Maximum length of the queue of pending connections. */
            backlog?: number;
            /** Restrict an `AF_INET6` socket to IPv6 only. */
            ipv6Only?: boolean;
            /** Allow reuse of a local address that is in a `TIME_WAIT` state (`SO_REUSEADDR`). */
            reuseAddr?: boolean;
        }

        /**
        * @category Networking
        */
        interface TLSListenOptions extends ListenOptions {
            /** PEM-encoded server certificate. Required. */
            cert: string;
            /** PEM-encoded server private key. Required. */
            key: string;
            /**
             * PEM-encoded CA certificate(s) to verify client certificates against (mutual TLS). Defaults to the
             * ones `fetch()` trusts. Only used with `verifyPeer`.
             */
            ca?: string | ArrayBufferView | Array<string | ArrayBufferView>;
            /** Whether to require and verify a client certificate (mutual TLS). Defaults to false. */
            verifyPeer?: boolean;
            /** ALPN protocol list to offer. */
            alpn?: string[];
        }

        /**
        * Listens for incoming connections on the selected transport.
        * Returns the appropriate Direct Sockets object.
        *
        * @category Networking
        * @param transport Transport type.
        * @param host Hostname for listening on.
        * @param port Listening port (where applicable).
        * @param options Extra listen options.
        */
        function listen(transport: 'tcp', host: string, port?: number, options?: ListenOptions): Promise<TCPServerSocket>;
        function listen(transport: 'tls', host: string, port?: number, options?: TLSListenOptions): Promise<TLSServerSocket>;
        function listen(transport: 'pipe', host: string, options?: ListenOptions): Promise<PipeServerSocket>;
        function listen(transport: 'udp', host?: string, port?: number, options?: ListenOptions): Promise<UDPSocket>;

        /**
        * Current process ID.
        *
        * @category Process
        */
        const pid: number;

        /**
        * Parent process ID.
        *
        * @category Process
        */
        const ppid: number;

        namespace system{
            /**
            * @category System
            */
            interface UserInfo {
                userName: string;
                userId: number;
                groupId: number;
                shell: string | null;
                homeDir: string | null;
            }

            /**
            * @category System
            */
            interface CpuTimes {
                user: number;
                nice: number;
                sys: number;
                idle: number;
                irq: number;
            }

            /**
            * @category System
            */
            interface CpuInfo {
                model: string;
                speed: number;
                times: CpuTimes;
            }

            /**
            * @category System
            */
            interface NetworkInterface {
                name: string;
                address: string;
                mac: string;
                scopeId?: number;
                netmask: string;
                internal: boolean;
            }
        }

        /**
        * @namespace
        * System information.
        *
        * @category System
        */
        const system: {
            /**
            * Information about the CPUs in the system.
            */
            readonly cpus: system.CpuInfo[];

            /**
            * System load average.
            * See [getloadavg(3)](https://man7.org/linux/man-pages/man3/getloadavg.3.html)
            */
            readonly loadAvg: [ number, number, number ];

            /**
            * Information about the network interfaces in the system.
            */
            readonly networkInterfaces: system.NetworkInterface[];

            /**
            * System uptime.
            */
            readonly uptime: number;

            /**
            * Current user information from the password database.
            */
            readonly userInfo: system.UserInfo;
        }

        /**
        * @category Utilities
        */
        interface ConsolePrinterOptions {
            /** output message to stderr instead of stdout */
            isWarn?: boolean;

            /** how much to indent the message (level of groups) */
            indent: number;
        }

        /**
        * Creates a custom `console` object.
        *
        * @category Utilities
        */
        function createConsole(opts: {
            /** function to print messages to somewhere, see https://console.spec.whatwg.org/#printer */
            printer: (logLevel: string, args: unknown[], options: ConsolePrinterOptions) => void,
            /**
            * function to handle normal log messages, see https://console.spec.whatwg.org/#logger
            *
            * `options` is only passed for warnings of the console itself, such as an unknown timer. The
            * indentation is only passed to `printer`.
            */
            logger?: (logLevel: string, args: unknown[], options?: { isWarn?: boolean }) => void,
            /** function to clear the console, e.g. send the ASCII ctrl character */
            clearConsole?: () => void,
            /** format given values, either by using a format string as first param or otherwise display values in a well readable format, see https://console.spec.whatwg.org/#formatter */
            formatter?: (args: unknown[]) => string,
            /** format js values to be well readable */
            inspect?: (args: unknown[]) => string,
        }): typeof console;

        // WebSocket client

        /**
        * Options that the `WebSocket` constructor takes in place of the subprotocols.
        *
        * @category Networking
        */
        interface WebSocketOptions {
            /** Subprotocols to offer to the server. The connection fails if it chooses none of them. */
            protocols?: string | string[];
            /**
             * Headers to add to the handshake request. A header that belongs to the handshake
             * itself, such as `Host` or `Sec-WebSocket-Protocol`, throws a `TypeError`.
             */
            headers?: HeadersInit | Iterable<readonly [string, string]>;
        }

        /**
        * The `WebSocket` constructor with the options that neko.js adds to it.
        *
        * TypeScript's own declaration of `WebSocket` can't be extended, so `new WebSocket()` rejects
        * the options. Give the constructor this type first:
        *
        * ```ts
        * const NekoWebSocket = WebSocket as neko.WebSocketConstructor;
        *
        * const ws = new NekoWebSocket('wss://example.com/ws', {
        *     headers: { 'Authorization': 'Bearer my-token' },
        * });
        * ```
        *
        * @category Networking
        */
        interface WebSocketConstructor {
            prototype: WebSocket;
            new(url: string | URL, protocolsOrOptions?: string | string[] | WebSocketOptions): WebSocket;
            readonly CONNECTING: 0;
            readonly OPEN: 1;
            readonly CLOSING: 2;
            readonly CLOSED: 3;
        }

        // HTTP Server API

        /**
        * Handler function for incoming HTTP requests.
        *
        * @category HTTP Server
        */
        type FetchHandler = (request: Request, context: RequestContext) => Response | Promise<Response> | void;

        /**
        * Context object passed to the fetch handler alongside the request.
        *
        * @category HTTP Server
        */
        interface RequestContext {
            /** The server instance, useful for WebSocket upgrades. */
            server: Server;
            /** The remote client IP address. */
            remoteAddress: string;
            /**
            * The HTTP version the request was received over: `"2"` for HTTP/2
            * (negotiated via ALPN on a TLS connection), `"3"` for HTTP/3,
            * `"1.0"` for HTTP/1.0 or `"1.1"` otherwise.
            */
            httpVersion: string;
        }

        /**
        * TLS options for enabling HTTPS on the server.
        *
        * @category HTTP Server
        */
        interface TlsOptions {
            /** TLS certificate chain in PEM format. */
            cert: string;
            /** TLS private key in PEM format. */
            key: string;
            /** CA certificate(s) in PEM format, for client certificate verification. */
            ca?: string | ArrayBufferView | Array<string | ArrayBufferView>;
            /** Passphrase for an encrypted private key. */
            passphrase?: string;
            /** If `true`, the server requires a valid client certificate. Implies use of {@link ca}. */
            requestCert?: boolean;
            /**
             * ALPN protocol list to advertise during the TLS handshake, in
             * preference order. When omitted, the server offers every enabled
             * protocol (`['h2', 'http/1.1']`). Restrict it to require a
             * particular protocol — e.g. `['h2']` to require HTTP/2, so a
             * client that cannot speak h2 fails the ALPN handshake instead of
             * falling back to HTTP/1.1.
             */
            alpn?: string[];
        }

        /**
        * Options for configuring the HTTP server.
        *
        * @category HTTP Server
        */
        interface ServeOptions {
            /**
             * Handler function called for each incoming HTTP request.
             *
             * `request.method` is the method as the client sent it. Over
             * HTTP/2 and HTTP/3 that is any method, over HTTP/1.1 only the ones
             * in Node's `http.METHODS`: any other gets a 400 response, and so do
             * a header name with characters that are not allowed and a `Host` that
             * is not just a host with an optional port. `CONNECT` gets a 405
             * response. The handler is not called for these.
             */
            fetch: FetchHandler;
            /**
             * Port to listen on. Defaults to `0` (random available port).
             *
             * If another server or program listens on the same address and port,
             * {@link serve} throws an error with the `code` `'EADDRINUSE'`.
             */
            port?: number;
            /**
             * IP address to listen on, such as `'127.0.0.1'` or `'::1'`. Defaults
             * to `'0.0.0.0'`, which is every IPv4 address of this machine.
             *
             * {@link serve} throws a `TypeError` for anything else. For a host
             * name, pass `(await neko.lookup('localhost')).ip`.
             *
             * A link-local IPv6 address needs its network interface, as in
             * `'fe80::1%eth0'`. On Windows, that is a number, the `scopeId` in
             * `neko.system.networkInterfaces`, as in `'fe80::1%12'`.
             */
            listenIp?: string;
            /**
             * Optional WebSocket event handlers for upgraded connections.
             *
             * WebSockets use HTTP/1.1, so clients can't open one if
             * {@link TlsOptions.alpn} leaves out `'http/1.1'`.
             */
            websocket?: WebSocketHandlers;
            /** TLS options for enabling HTTPS. When provided, the server listens for HTTPS connections. */
            tls?: TlsOptions;
            /**
             * If `true`, also serve HTTP/3 over QUIC (UDP) on the same port and
             * advertise it to HTTP/1.1 and HTTP/2 clients with an `Alt-Svc`
             * response header. Requires {@link tls} (QUIC is always TLS 1.3).
             * With `port: 0`, if the UDP side of the auto-assigned port can't be
             * bound, the server picks another port so TCP and UDP still share
             * one port. Defaults to `false`.
             */
            http3?: boolean;
        }

        /**
        * Event handlers for WebSocket connections upgraded via {@link Server.upgrade}.
        *
        * @category HTTP Server
        */
        interface WebSocketHandlers {
            /** Called when a WebSocket connection is established. */
            open?(ws: ServerWebSocket): void;
            /**
             * Called when a message is received. `data` is a string for a text message and an
             * `ArrayBuffer` for a binary one.
             */
            message?(ws: ServerWebSocket, data: string | ArrayBuffer): void;
            /**
             * Called when the WebSocket connection is closed. `code` and `reason` are what the
             * client's Close frame says, whoever closed the connection. The code is `1005` if the
             * frame has none, and `1006` if the connection ended without one.
             *
             * If the client closes first, this comes after the messages sent until then. It runs once
             * the client has ended the connection as well, or 15 seconds after the closing handshake
             * if the client leaves it open.
             */
            close?(ws: ServerWebSocket, code: number, reason: string): void;
            /** Called when an error occurs on the WebSocket connection. */
            error?(ws: ServerWebSocket, error: Error): void;
        }

        /**
        * A WebSocket connection created by upgrading an HTTP request via {@link Server.upgrade}.
        *
        * @category HTTP Server
        */
        interface ServerWebSocket {
            /** Arbitrary data associated with this connection, set via {@link UpgradeOptions.data}. */
            readonly data: unknown;
            /** Send a text message. */
            sendText(data: string): void;
            /** Send a binary message. */
            sendBinary(data: ArrayBuffer | Uint8Array): void;
            /**
             * Close the connection, after the messages sent so far. A slow client gets the time that
             * it needs for them, but one that takes nothing for 15 seconds is cut off. This can also
             * happen to one that reads less than about 40 KB per second.
             *
             * Once the client's system has all of it, the client has 15 seconds to answer the Close
             * frame, or up to 2 minutes if it was slow until then. That it goes on sending messages
             * doesn't give it more time. On Windows, the 15 seconds start when the server's system has
             * taken the last message, and a client that is still reading by then is cut off.
             *
             * @param code `1000` by default. Any code that may be sent: `1000` to `1003`, `1007` to
             * `1014` and `3000` to `4999`. For `1005` and `1006`, which the close handler can get,
             * the client gets no code.
             * @param reason Cut to 123 bytes of UTF-8.
             */
            close(code?: number, reason?: string): void;
        }

        /**
        * Options for upgrading an HTTP request to a WebSocket connection.
        *
        * @category HTTP Server
        */
        interface UpgradeOptions {
            /** Arbitrary data to associate with the WebSocket connection, accessible as `ws.data`. */
            data?: unknown;
            /**
             * Headers to add to the answer that accepts the connection. `Sec-WebSocket-Protocol`
             * tells the client which of the subprotocols it offered the server chooses. Without
             * it, or with an empty one, the server chooses none. It is left out if the client
             * offered none.
             */
            headers?: Headers | Record<string, string>;
        }

        /**
        * An HTTP server instance.
        *
        * @category HTTP Server
        */
        interface Server extends AsyncDisposable {
            /** The port the server is listening on. */
            readonly port: number;
            /**
            * Stop accepting new connections and close the server. Requests in
            * progress are cut off. Clients of a WebSocket get the messages sent
            * so far and a Close frame with the code `1001`. One that takes
            * longer than 5 seconds for all of it is cut off. The returned
            * promise resolves once all connections are closed and the `close`
            * handlers have run. Idempotent; subsequent calls return the same
            * promise.
            *
            * Aliased as `Symbol.asyncDispose`, so
            * `await using server = neko.serve(...)` closes it automatically at
            * scope exit.
            */
            close(): Promise<void>;
            /**
            * Upgrade an HTTP request to a WebSocket connection. Must be called
            * synchronously inside the fetch handler. If it isn't, the client gets
            * the `Response` of the handler as for any other request.
            *
            * @param request The incoming request with an `Upgrade: websocket` header.
            * @param options Options for the WebSocket connection.
            * @returns `true` if the client gets its WebSocket. `false` if there can't
            * be one: the client didn't ask for it, the server has no `websocket`
            * option, or it's too late.
            */
            upgrade(request: Request, options?: UpgradeOptions): boolean;
        }

        /**
        * Start an HTTP server.
        *
        * ```js
        * const server = neko.serve({
        *     fetch(request) {
        *         return new Response('Hello World!');
        *     },
        *     port: 8080,
        * });
        * ```
        *
        * A shorthand is also available when only a fetch handler is needed:
        *
        * ```js
        * const server = neko.serve((request) => new Response('Hello!'));
        * ```
        *
        * To enable HTTPS, provide TLS certificate and key as PEM strings:
        *
        * ```js
        * const cert = new TextDecoder().decode(await neko.readFile('cert.pem'));
        * const key = new TextDecoder().decode(await neko.readFile('key.pem'));
        *
        * const server = neko.serve({
        *     fetch(request) {
        *         return new Response('Hello HTTPS!');
        *     },
        *     port: 8443,
        *     tls: { cert, key },
        * });
        * ```
        *
        * `close()` returns a promise that resolves once the server has fully
        * shut down; prefer `await server.close()` (or `await using`) when you
        * need to wait for the listening socket to be released:
        *
        * ```js
        * await using server = neko.serve(request => new Response('ok'));
        * // ...use server...
        * // server.close() runs automatically at scope exit.
        * ```
        *
        * @category HTTP Server
        * @param options Server options or a fetch handler function.
        * @returns The server instance.
        */
        function serve(options: ServeOptions | FetchHandler): Server;

        /**
        * Mapping from a bare specifier (or a `/`-terminated prefix) to a path
        * or URL the specifier should resolve to. Paths starting with `./` or
        * `../` are resolved against the `baseDir` argument passed to
        * `neko.setImportMap()`. Mapping a key to `null` blocks the import.
        *
        * @category Modules
        */
        interface ImportMap {
            imports?: Record<string, string | null>;
            scopes?: Record<string, Record<string, string | null>>;
        }

        /**
        * Install an [import map](https://github.com/WICG/import-maps) that
        * remaps bare specifiers (e.g. `"lodash"`) and prefixes (e.g.
        * `"lodash/"`) to file paths or URLs. Like `--import-map`, but driven
        * from JavaScript, and only for the main thread or the Worker that calls
        * it. Workers it starts use the map of `--import-map` or `app.json`, if
        * there is one. To use a map in all of them, call `setImportMap()` in a
        * `--preload` module.
        *
        * Must be called before the affected `import` / dynamic `import()` runs
        * — modules already loaded into the runtime are not retroactively
        * remapped. Only one import map is active at a time; calling
        * `setImportMap()` again replaces the previous one.
        *
        * @example
        * ```js
        * neko.setImportMap({
        *     imports: {
        *         'lodash': './vendor/lodash/index.js',
        *         'lodash/': './vendor/lodash/',
        *         'blocked': null,
        *     },
        *     scopes: {
        *         './legacy/': {
        *             'pkg': './vendor/pkg-v1/index.js',
        *         },
        *     },
        * }, import.meta.dirname);
        *
        * const _ = await import('lodash');
        * ```
        *
        * @category Modules
        * @param map The import map. Relative targets resolve against `baseDir`.
        * @param baseDir Directory used to resolve relative paths in `map`.
        */
        function setImportMap(map: ImportMap, baseDir: string): void;
    }

    // TypeScript rejects a property that @types/node declares with another type or modifier, so
    // `dirname` can't be optional here. `basename` and `path` follow it.
    interface ImportMeta {
        /**
         * Whether this is the module the program was started with. Always `false` in a Worker, in
         * the file given to `neko serve`, and if a `--preload` module has already loaded the file.
         */
        main: boolean;
        /**
         * Absolute path of the directory the module is in, with symbolic links resolved.
         * `undefined` if the module was not loaded from a file.
         */
        dirname: string;
        /** File name of the module. `undefined` if the module was not loaded from a file. */
        basename: string;
        /**
         * Absolute path of the module, with symbolic links resolved. `undefined` if the module was
         * not loaded from a file.
         */
        path: string;
    }

    // Direct Sockets API
    // See https://wicg.github.io/direct-sockets/

    /**
    * @category Networking
    */
    interface TCPSocketOpenInfo {
        readable: ReadableStream<neko.NonSharedUint8Array>;
        writable: WritableStream<Uint8Array>;
        localAddress: string;
        localPort: number;
        remoteAddress: string;
        remotePort: number;
    }

    /**
    * @category Networking
    */
    interface TCPSocketOptions {
        /** Disable Nagle's algorithm (sets `TCP_NODELAY`). */
        noDelay?: boolean;
        /** TCP keep-alive idle delay, in seconds. Enables keep-alive when set. */
        keepAliveDelay?: number;
        /** Force the address family used to resolve the remote address. */
        dnsQueryType?: 'ipv4' | 'ipv6';
    }

    /**
    * @category Networking
    */
    class TCPSocket {
        constructor(remoteAddress: string, remotePort: number, options?: TCPSocketOptions);
        readonly opened: Promise<TCPSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Ends the streams, even if they are locked: reading ends once the data that
        * has arrived is read, and writing fails with an `AbortError`.
        * If the socket is not open yet, {@link opened} rejects with an `AbortError`.
        *
        * The class is also async-disposable: at the end of an
        * `await using s = new TCPSocket(...)` scope the socket is closed and
        * {@link closed} is awaited.
        */
        close(): void;
    }
    interface TCPSocket extends AsyncDisposable {}

    /**
    * @category Networking
    */
    interface TCPServerSocketOpenInfo {
        readable: ReadableStream<TCPSocket>;
        localAddress: string;
        localPort: number;
    }

    /**
    * @category Networking
    */
    interface TCPServerSocketOptions {
        /** Local port to listen on. Defaults to an OS-assigned port (`0`). */
        localPort?: number;
        /** Maximum length of the queue of pending connections. */
        backlog?: number;
        /** Restrict an `AF_INET6` socket to IPv6 only. */
        ipv6Only?: boolean;
    }

    /**
    * @category Networking
    */
    class TCPServerSocket {
        constructor(localAddress: string, options?: TCPServerSocketOptions);
        readonly opened: Promise<TCPServerSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Also async-disposable: at the end of an
        * `await using s = new TCPServerSocket(...)` scope the listener is
        * closed and {@link closed} is awaited.
        */
        close(): void;
    }
    interface TCPServerSocket extends AsyncDisposable {}

    /**
    * Information about an opened TLS socket connection.
    *
    * @category Networking
    */
    interface TLSSocketOpenInfo {
        readable: ReadableStream<neko.NonSharedUint8Array>;
        writable: WritableStream<Uint8Array>;
        localAddress: string;
        localPort: number;
        remoteAddress: string;
        remotePort: number;
        /** The ALPN protocol negotiated during the TLS handshake, or null. */
        alpn: string | null;
    }

    /**
    * Options for creating a TLS client socket.
    *
    * @category Networking
    */
    interface TLSSocketOptions {
        /** Server Name Indication hostname. Defaults to remoteAddress. */
        sni?: string;
        /** ALPN protocol list to negotiate. */
        alpn?: string[];
        /**
         * PEM-encoded CA certificate(s) to trust. Defaults to the ones `fetch()` trusts: the embedded
         * Mozilla CA bundle and, on macOS and Windows, the CAs installed in the system, unless `--tls-ca`
         * or an environment variable changes that.
         */
        ca?: string | ArrayBufferView | Array<string | ArrayBufferView>;
        /** PEM-encoded client certificate for mutual TLS. */
        cert?: string;
        /** PEM-encoded client private key for mutual TLS. */
        key?: string;
        /** Whether to verify the server's certificate. Defaults to true. */
        verifyPeer?: boolean;
        noDelay?: boolean;
        keepAliveDelay?: number;
        dnsQueryType?: 'ipv4' | 'ipv6';
    }

    /**
    * A TLS client socket. Wraps a TCP connection with TLS encryption.
    * All data read from the readable stream and written to the writable stream is automatically
    * encrypted/decrypted — JS only sees plaintext.
    *
    * @category Networking
    */
    class TLSSocket {
        constructor(remoteAddress: string, remotePort: number, options?: TLSSocketOptions);
        readonly opened: Promise<TLSSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Ends the streams, even if they are locked: reading ends once the data that
        * has arrived is read, and writing fails with an `AbortError`.
        * If the socket is not open yet, {@link opened} rejects with an `AbortError`.
        *
        * Also async-disposable: at the end of an
        * `await using s = new TLSSocket(...)` scope the socket is closed and
        * {@link closed} is awaited.
        */
        close(): void;
    }
    interface TLSSocket extends AsyncDisposable {}

    /**
    * Information about an opened TLS server socket.
    *
    * @category Networking
    */
    interface TLSServerSocketOpenInfo {
        readable: ReadableStream<TLSSocket>;
        localAddress: string;
        localPort: number;
    }

    /**
    * Options for creating a TLS server socket.
    *
    * @category Networking
    */
    interface TLSServerSocketOptions {
        localPort?: number;
        /** PEM-encoded server certificate. Required. */
        cert: string;
        /** PEM-encoded server private key. Required. */
        key: string;
        /**
         * PEM-encoded CA certificate(s) to verify client certificates against (mutual TLS). Defaults to the
         * ones `fetch()` trusts. Only used with `verifyPeer`.
         */
        ca?: string | ArrayBufferView | Array<string | ArrayBufferView>;
        /** Whether to require and verify a client certificate (mutual TLS). Defaults to false. */
        verifyPeer?: boolean;
        /** ALPN protocol list to offer. */
        alpn?: string[];
        backlog?: number;
        ipv6Only?: boolean;
    }

    /**
    * A TLS server socket. Listens for incoming TLS connections.
    * Accepted clients are {@link TLSSocket} instances with TLS already negotiated.
    *
    * @category Networking
    */
    class TLSServerSocket {
        constructor(localAddress: string, options: TLSServerSocketOptions);
        readonly opened: Promise<TLSServerSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Also async-disposable: at the end of an
        * `await using s = new TLSServerSocket(...)` scope the listener is
        * closed and {@link closed} is awaited.
        */
        close(): void;
    }
    interface TLSServerSocket extends AsyncDisposable {}

    /**
    * @category Networking
    * @typeParam TData {@link neko.NonSharedUint8Array} in the messages you receive. The ones you
    * send can hold any `Uint8Array`.
    */
    interface UDPMessage<TData extends Uint8Array = Uint8Array> {
        data: TData;
        remoteAddress?: string;
        remotePort?: number;
    }

    /**
    * @category Networking
    */
    interface UDPSocketOpenInfo {
        readable: ReadableStream<UDPMessage<neko.NonSharedUint8Array>>;
        writable: WritableStream<UDPMessage>;
        localAddress: string;
        localPort: number;
        remoteAddress?: string;
        remotePort?: number;
        multicastController: MulticastController;
    }

    /**
    * @category Networking
    */
    interface MulticastController {
        /**
         * Joins a multicast group.
         */
        joinGroup(ipAddress: string): Promise<void>;
        /**
         * Leaves a multicast group.
         */
        leaveGroup(ipAddress: string): Promise<void>;
        /**
         * A frozen array of currently joined multicast group addresses.
         */
        readonly joinedGroups: readonly string[];
    }

    /**
    * @category Networking
    */
    interface UDPSocketOptions {
        /** Default remote address for sent datagrams (connects the socket). */
        remoteAddress?: string;
        /** Default remote port for sent datagrams. */
        remotePort?: number;
        /** Local address to bind to. */
        localAddress?: string;
        /** Local port to bind to. Defaults to an OS-assigned port (`0`). */
        localPort?: number;
        /** Force the address family used to resolve addresses. */
        dnsQueryType?: 'ipv4' | 'ipv6';
        /** Allow reuse of a local address already in use (`SO_REUSEADDR`). */
        reuseAddr?: boolean;
        /** Restrict an `AF_INET6` socket to IPv6 only. */
        ipv6Only?: boolean;
        /**
         * Enable sending to broadcast addresses (`SO_BROADCAST`). Default is false.
         */
        broadcast?: boolean;
        /**
         * TTL for multicast packets. Each router hop decrements this value. Default is 1.
         */
        multicastTimeToLive?: number;
        /**
         * Whether packets sent to the multicast group are looped back to the sender. Default is true.
         */
        multicastLoopback?: boolean;
        /**
         * Permits address reuse, essential for multiple applications listening on the same multicast address/port. Default is false.
         */
        multicastAllowAddressSharing?: boolean;
    }

    /**
    * @category Networking
    */
    class UDPSocket {
        constructor(options: UDPSocketOptions);
        readonly opened: Promise<UDPSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Ends the streams, even if they are locked: reading ends once the data that
        * has arrived is read, and writing fails with an `AbortError`.
        *
        * Also async-disposable: at the end of an
        * `await using s = new UDPSocket(...)` scope the socket is closed and
        * {@link closed} is awaited.
        */
        close(): void;
    }
    interface UDPSocket extends AsyncDisposable {}

    /**
    * @category Networking
    */
    interface PipeSocketOpenInfo {
        readable: ReadableStream<neko.NonSharedUint8Array>;
        writable: WritableStream<Uint8Array>;
        localAddress: string;
        remoteAddress: string;
    }

    /**
    * @category Networking
    */
    class PipeSocket {
        constructor(path: string);
        readonly opened: Promise<PipeSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Ends the streams, even if they are locked: reading ends once the data that
        * has arrived is read, and writing fails with an `AbortError`.
        * If the socket is not open yet, {@link opened} rejects with an `AbortError`.
        *
        * Also async-disposable: at the end of an
        * `await using s = new PipeSocket(...)` scope the socket is closed and
        * {@link closed} is awaited.
        */
        close(): void;
    }
    interface PipeSocket extends AsyncDisposable {}

    /**
    * @category Networking
    */
    interface PipeServerSocketOpenInfo {
        readable: ReadableStream<PipeSocket>;
        localAddress: string;
    }

    /**
    * @category Networking
    */
    interface PipeServerSocketOptions {
        /** Maximum length of the queue of pending connections. */
        backlog?: number;
    }

    /**
    * @category Networking
    */
    class PipeServerSocket {
        constructor(path: string, options?: PipeServerSocketOptions);
        readonly opened: Promise<PipeServerSocketOpenInfo>;
        readonly closed: Promise<void>;
        /**
        * Initiates close. Use {@link closed} to await full teardown.
        *
        * Also async-disposable: at the end of an
        * `await using s = new PipeServerSocket(...)` scope the listener is
        * closed and {@link closed} is awaited.
        */
        close(): void;
    }
    interface PipeServerSocket extends AsyncDisposable {}

    /**
    * Options for creating a WebSocket stream.
    *
    * @category Networking
    */
    interface WebSocketStreamOptions extends neko.WebSocketOptions {
        /** Closes the connection when aborted before it is open. Has no effect afterwards. */
        signal?: AbortSignal;
    }

    /**
    * Information about an opened WebSocket stream.
    *
    * @category Networking
    */
    interface WebSocketOpenInfo {
        /**
         * The received messages: a string for a text message, a `Uint8Array` for a binary one.
         * Canceling it closes the connection.
         */
        readable: ReadableStream<string | neko.NonSharedUint8Array>;
        /**
         * Sends each chunk as one message: a string as text, anything else as binary. Closing or
         * aborting it closes the connection.
         */
        writable: WritableStream<string | ArrayBuffer | ArrayBufferView | Blob>;
        /** Always an empty string: neko.js does not support any extensions. */
        extensions: string;
        /** The subprotocol the server selected, or an empty string if none was offered. */
        protocol: string;
    }

    /**
    * How a WebSocket connection is closed.
    *
    * @category Networking
    */
    interface WebSocketCloseInfo {
        /**
         * To close a connection, use `1000` or a code of your own from `3000` to `4999`. Any other
         * code throws an `InvalidAccessError`, but `closed` can report it.
         */
        closeCode?: number;
        /** At most 123 bytes in UTF-8. With a reason, the code is `1000` by default. */
        reason?: string;
    }

    /**
    * What the promises and streams of a {@link WebSocketStream} fail with when the connection can't
    * be established or is lost.
    *
    * Pass one to `readable.cancel()` or `writable.abort()` to close the connection with its code
    * and reason.
    *
    * @category Networking
    */
    class WebSocketError extends DOMException {
        constructor(message?: string, init?: WebSocketCloseInfo);
        /** `null` if there is no code, for example because the connection was lost. */
        readonly closeCode: number | null;
        readonly reason: string;
    }

    /**
    * A WebSocket client connection whose messages are read and written as streams.
    *
    * ```js
    * const wss = new WebSocketStream('wss://example.com/ws', {
    *     headers: { 'Authorization': 'Bearer my-token' },
    * });
    * const { readable, writable } = await wss.opened;
    * const writer = writable.getWriter();
    *
    * await writer.write('hello');
    *
    * for await (const message of readable) {
    *     console.log(message);
    * }
    * ```
    *
    * @category Networking
    */
    class WebSocketStream {
        constructor(url: string | URL, options?: WebSocketStreamOptions);
        /** The URL of the connection, normalized. */
        readonly url: string;
        /**
         * Rejects with a {@link WebSocketError} if the connection can't be established, or with the
         * reason of the signal if it is aborted first.
         */
        readonly opened: Promise<WebSocketOpenInfo>;
        /**
         * Resolves once the connection is closed. The code is `1005` if the Close frame has none.
         * Rejects like {@link opened}, and with a {@link WebSocketError} if the connection is lost.
         */
        readonly closed: Promise<Required<WebSocketCloseInfo>>;
        /** Initiates close. Use {@link closed} to await it. */
        close(closeInfo?: WebSocketCloseInfo): void;
    }

    /**
    * neko.js adds `Symbol.dispose` to {@link Worker}, so
    * `using w = new Worker(url)` terminates the worker at scope exit.
    *
    * As in Node.js, a worker ends once it has nothing left to do. A `message`
    * listener or an open `BroadcastChannel` in the worker keeps it running.
    *
    * `terminate()` waits until the worker has stopped, but not for a C function
    * called through `neko:ffi` that takes long: it goes on in the background.
    * It stops a query of `neko:sqlite`, see the description of that module.
    *
    * An uncaught error ends the worker and fires an `ErrorEvent` on this
    * object. Before that, the worker gets an event of its own, and nothing
    * reaches this object if a listener there calls `preventDefault()`:
    *
    * | Error | Event in the worker | After `preventDefault()` |
    * |-------|---------------------|--------------------------|
    * | Thrown by a timer, a microtask, an event listener or another callback | `error` | The worker goes on |
    * | An unhandled rejection, or thrown at the top level of the module | `unhandledrejection` | The worker goes on |
    * | The module can't be loaded, for example because of a syntax error | `error`, which only a `--preload` module can listen for | The worker still ends |
    */
    interface Worker extends Disposable {}
}

export {};
