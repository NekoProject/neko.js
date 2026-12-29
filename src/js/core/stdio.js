import core from 'tjs:internal/core';

import { writeAll } from './fs.js';

const CHUNK_SIZE = 16640;

// What console.log() prints while a pipe is still taking a chunk of neko.stdout. It is printed after
// that chunk, not in the middle of it. The keys are the descriptors with such a chunk.
const waitingText = new Map();

function printNow(fd, text) {
    if (fd === core.STDOUT_FILENO) {
        core.stdoutPrint(text);
    } else {
        core.stderrPrint(text);
    }
}

core.print = (fd, text) => {
    if (waitingText.has(fd)) {
        waitingText.set(fd, waitingText.get(fd) + text);
    } else {
        printNow(fd, text);
    }
};

// A stream does not tell its source when a reader is released, and the read that this reader
// was waiting for would keep the handle reading, and the event loop alive.
class StdioReader extends ReadableStreamDefaultReader {
    #stream;
    #stopRead;

    constructor(stream, stopRead) {
        super(stream);
        this.#stream = stream;
        this.#stopRead = stopRead;
    }

    releaseLock() {
        super.releaseLock();

        // This reader may have been released before, and the stream belongs to another one now.
        if (!this.#stream.locked) {
            this.#stopRead();
        }
    }
}

class StdioReadableStream extends ReadableStream {
    #handle;
    #type;
    #closedState;
    #stopRead;

    constructor(handle, type) {
        // Shared state object so source callbacks can mark the stream as closed.
        const state = { closed: false };
        let stopRead;

        if (type === 'file') {
            super({
                autoAllocateChunkSize: CHUNK_SIZE,
                type: 'bytes',
                async pull(controller) {
                    const buf = controller.byobRequest.view;

                    try {
                        const nread = await handle.read(buf);

                        if (nread === null) {
                            state.closed = true;
                            controller.close();
                            controller.byobRequest.respond(0);
                        } else {
                            controller.byobRequest.respond(nread);
                        }
                    } catch (e) {
                        controller.error(e);
                    }
                },
                cancel() {
                    state.closed = true;
                }
            });
        } else {
            let reading = false;

            stopRead = () => {
                if (reading) {
                    handle.stopRead();
                    reading = false;
                }
            };

            super({
                start(controller) {
                    handle.onread = (data, error) => {
                        // Before enqueue(), which pulls again if another read is waiting.
                        stopRead();

                        if (error) {
                            handle.onread = null;
                            controller.error(error);
                        } else if (data === null) {
                            handle.onread = null;
                            state.closed = true;
                            controller.close();
                        } else {
                            controller.enqueue(data);
                        }
                    };
                },
                pull() {
                    if (!reading) {
                        reading = true;
                        handle.startRead();
                    }
                },
                cancel() {
                    stopRead();
                    handle.onread = null;
                    state.closed = true;
                }
            }, {
                // Don't eagerly pull: only start native I/O when the
                // consumer actually calls read(), so accessing the
                // stream doesn't keep the event loop alive.
                highWaterMark: 0,
            });
        }

        this.#handle = handle;
        this.#type = type;
        this.#closedState = state;
        this.#stopRead = stopRead;
    }

    getReader(options) {
        // A read from a file finishes by itself.
        if (this.#type === 'file' || options?.mode !== undefined) {
            return super.getReader(options);
        }

        return new StdioReader(this, this.#stopRead);
    }

    get isClosed() {
        return this.#closedState.closed;
    }

    get isTerminal() {
        return this.#type === 'tty';
    }

    get type() {
        return this.#type;
    }

    setRawMode(rawMode) {
        if (!this.isTerminal) {
            throw new Error('not a terminal');
        }

        const ttyMode = rawMode ? core.TTY_MODE_RAW : core.TTY_MODE_NORMAL;

        this.#handle.setMode(ttyMode);
    }
}

class StdioWritableStream extends WritableStream {
    #handle;
    #type;
    #closedState;

    constructor(handle, type, fd) {
        // Shared state object so sink callbacks can mark the stream as closed.
        const state = { closed: false };

        if (type === 'file') {
            super({
                async write(chunk) {
                    await writeAll(handle, chunk);
                },
                close() {
                    state.closed = true;
                },
                abort() {
                    state.closed = true;
                }
            });
        } else {
            // createHandle() makes the writes to these blocking, so they have finished or failed when
            // handle.write() returns. Waiting for onwrite could take forever: libuv never calls it
            // when the pipe was opened for overlapped I/O.
            const isBlockingPipe = type === 'pipe' && core.platform === 'windows';
            let pendingWrite;

            handle.onwrite = error => {
                if (waitingText.has(fd)) {
                    const text = waitingText.get(fd);

                    waitingText.delete(fd);
                    printNow(fd, text);
                }

                if (error) {
                    pendingWrite?.reject(error);
                } else {
                    pendingWrite?.resolve();
                }
            };

            super({
                async write(chunk) {
                    // Returns true if everything was written at once.
                    if (!handle.write(chunk) && !isBlockingPipe) {
                        pendingWrite = Promise.withResolvers();

                        // A terminal has taken the whole chunk by now.
                        if (type === 'pipe') {
                            waitingText.set(fd, '');
                        }

                        await pendingWrite.promise;
                    }
                },
                close() {
                    state.closed = true;

                    // Don't let the handle keep the event loop alive
                    // now that writing is done.
                    handle.unref();
                },
                abort() {
                    state.closed = true;

                    // Don't let the handle keep the event loop alive
                    // now that writing is done.
                    handle.unref();
                }
            });
        }

        this.#handle = handle;
        this.#type = type;
        this.#closedState = state;
    }

    get isClosed() {
        return this.#closedState.closed;
    }

    get isTerminal() {
        return this.#type === 'tty';
    }

    get type() {
        return this.#type;
    }

    get width() {
        if (!this.isTerminal) {
            throw new Error('not a terminal');
        }

        return this.#handle.getWinSize().width;
    }

    get height() {
        if (!this.isTerminal) {
            throw new Error('not a terminal');
        }

        return this.#handle.getWinSize().height;
    }
}

function createHandle(fd) {
    const isStdin = fd === core.STDIN_FILENO;
    const type = core.guessHandle(fd);

    switch (type) {
        case 'tty': {
            const rawHandle = new core.TTY(fd, isStdin);

            // Do blocking writes for TTYs:
            // https://github.com/nodejs/node/blob/014dad5953a632f44e668f9527f546c6e1bb8b86/lib/tty.js#L112
            if (!isStdin && core.platform !== 'windows') {
                rawHandle.setBlocking(true);
            }

            return { handle: rawHandle, type, fd, isStdin };
        }

        case 'pipe': {
            const rawHandle = new core.Pipe();

            rawHandle.open(fd);

            // Do blocking writes on Windows.
            if (!isStdin && core.platform === 'windows') {
                rawHandle.setBlocking(true);
            }

            return { handle: rawHandle, type, fd, isStdin };
        }

        case 'file': {
            const rawHandle = new core.File(fd, pathByFd(fd));

            return { handle: rawHandle, type, fd, isStdin };
        }

        default:
            return undefined;
    }
}

function createStreamFromHandle(info) {
    if (!info) {
        return undefined;
    }

    if (info.isStdin) {
        return new StdioReadableStream(info.handle, info.type);
    }

    return new StdioWritableStream(info.handle, info.type, info.fd);
}

function pathByFd(fd) {
    switch (fd) {
        case core.STDIN_FILENO:
            return '<stdin>';
        case core.STDOUT_FILENO:
            return '<stdout>';
        case core.STDERR_FILENO:
            return '<stderr>';
        default:
            return '';
    }
}

function createStdioAccessor(fd) {
    let handleInfo;
    let stream;

    return () => {
        if (!handleInfo) {
            handleInfo = createHandle(fd);
        }

        if (!stream || stream.isClosed) {
            stream = createStreamFromHandle(handleInfo);
        }

        return stream;
    };
}

export const getStdin = createStdioAccessor(core.STDIN_FILENO);
export const getStdout = createStdioAccessor(core.STDOUT_FILENO);
export const getStderr = createStdioAccessor(core.STDERR_FILENO);
