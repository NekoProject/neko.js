import core from 'tjs:internal/core';

const kPipes = Symbol('pipes');

// Keep as much unread output as Node.js. By default, a stream counts chunks and would stop reading
// after a single short line. The pipe itself holds only a few hundred lines on Linux, however short
// they are, and a process that finds it full has to wait.
const outputStrategy = {
    highWaterMark: 64 * 1024,
    size: chunk => chunk.byteLength
};

function silentClose(handle) {
    try {
        handle.close();
    } catch {
        // Ignored.
    }
}

// A child can leave a process in the background that still writes to its pipes after the child has
// exited. When the GC collects the stream of such a pipe, go on reading and discard the output, as
// Node.js does: closing the pipe would end that process with SIGPIPE.
const collectedOutput = new FinalizationRegistry(handle => {
    try {
        handle.startRead();
    } catch {
        // The stream has closed the pipe already, or it was never opened.
        return;
    }

    handle.onread = data => {
        if (!data) {
            silentClose(handle);
        }
    };

    // A full pipe doesn't keep the program running before its stream is collected. Don't let it start
    // to, or the GC would decide whether the program ends.
    handle.unref();
});

async function readAllChunks(stream) {
    const reader = stream.getReader();
    const chunks = [];


    while (true) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        chunks.push(value);
    }

    let totalLength = 0;

    for (const chunk of chunks) {
        totalLength += chunk.byteLength;
    }

    const result = new Uint8Array(totalLength);
    let offset = 0;

    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return result;
}

class ProcessReadableStream extends ReadableStream {
    constructor(handle) {
        let reading = false;
        // Set on the handle only while it reads: it refers to the stream, and `collectedOutput` keeps
        // the handle.
        let onread;

        super({
            start(controller) {
                onread = (data, error) => {
                    if (error) {
                        handle.stopRead();
                        reading = false;
                        handle.onread = null;
                        controller.error(error);
                    } else if (data === null) {
                        handle.stopRead();
                        reading = false;
                        handle.onread = null;
                        controller.close();
                        silentClose(handle);
                    } else {
                        controller.enqueue(data);

                        if (controller.desiredSize <= 0) {
                            handle.stopRead();
                            reading = false;
                            handle.onread = null;
                        }
                    }
                };
            },
            pull() {
                if (!reading) {
                    reading = true;
                    handle.startRead();
                    handle.onread = onread;
                }
            },
            cancel() {
                if (reading) {
                    handle.stopRead();
                    reading = false;
                }

                handle.onread = null;
                silentClose(handle);
            }
        }, outputStrategy);

        collectedOutput.register(this, handle);
    }

    arrayBuffer() {
        return readAllChunks(this).then(bytes => bytes.buffer);
    }

    bytes() {
        return readAllChunks(this);
    }

    text() {
        return readAllChunks(this).then(bytes => new TextDecoder().decode(bytes));
    }
}

class ProcessWritableStream extends WritableStream {
    constructor(handle) {
        const queue = [];

        handle.onwrite = error => {
            const entry = queue.shift();

            if (entry) {
                if (error) {
                    entry.reject(error);
                } else {
                    entry.resolve();
                }
            }
        };

        super({
            async write(chunk) {
                // write() returns true when the chunk was fully written
                // inline (uv_try_write) and false when an async write was
                // queued, in which case onwrite fires on completion.
                if (!handle.write(chunk)) {
                    const { promise, resolve, reject } = Promise.withResolvers();

                    queue.push({ resolve, reject });
                    await promise;
                }
            },
            close() {
                silentClose(handle);
            },
            abort() {
                silentClose(handle);
            }
        });
    }
}

class Subprocess {
    #proc;
    #stdin;
    #stdout;
    #stderr;
    #waitPromise;

    constructor(proc, waitPromise, stdin, stdout, stderr) {
        core.markUncloneable(this);
        this.#proc = proc;
        this.#waitPromise = waitPromise;
        this.#stdin = stdin ?? null;
        this.#stdout = stdout ?? null;
        this.#stderr = stderr ?? null;
    }

    get pid() {
        return this.#proc.pid;
    }

    get stdin() {
        return this.#stdin;
    }

    get stdout() {
        return this.#stdout;
    }

    get stderr() {
        return this.#stderr;
    }

    kill(sig) {
        return this.#proc.kill(sig);
    }

    wait() {
        return this.#waitPromise;
    }

    async [Symbol.asyncDispose]() {
        try {
            this.#proc.kill('SIGTERM');
        } catch {
            // Already exited or no longer killable.
        }

        await this.#waitPromise;
    }
}

export function spawn(args, options) {
    const opts = { ...options };
    let stdin, stdout, stderr;

    if (opts.stdin === 'pipe') {
        const handle = new core.Pipe();

        opts.stdin = handle;
        stdin = new ProcessWritableStream(handle);
    }

    if (opts.stdout === 'pipe') {
        const handle = new core.Pipe();

        opts.stdout = handle;
        stdout = new ProcessReadableStream(handle);
    }

    if (opts.stderr === 'pipe') {
        const handle = new core.Pipe();

        opts.stderr = handle;
        stderr = new ProcessReadableStream(handle);
    }

    const { promise, resolve } = Promise.withResolvers();

    opts.onexit = resolve;

    const proc = core.spawn(args, opts);

    // While the process runs, its native object is never collected. As in Node.js, neither are its
    // pipes: the GC would close them, which the process sees as the end of its stdin, or as an error
    // when it writes.
    proc[kPipes] = [ stdin, stdout, stderr ];

    return new Subprocess(proc, promise, stdin, stdout, stderr);
}
