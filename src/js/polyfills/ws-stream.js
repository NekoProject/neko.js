import core from 'tjs:internal/core';

class WebSocketError extends DOMException {
    #closeCode;
    #reason;

    constructor(message = '', init = {}) {
        super(message, 'WebSocketError');

        let code = init.closeCode !== undefined ? init.closeCode : null;
        const reason = init.reason !== undefined ? String(init.reason) : '';

        if (code !== null) {
            if (code !== 1000 && !(code >= 3000 && code <= 4999)) {
                throw new DOMException(
                    `The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`,
                    'InvalidAccessError'
                );
            }
        }

        if (reason) {
            const encoder = new TextEncoder();

            if (encoder.encode(reason).byteLength > 123) {
                throw new SyntaxError('reason must be no longer than 123 bytes');
            }

            if (code === null) {
                code = 1000;
            }
        }

        this.#closeCode = code;
        this.#reason = reason;
    }

    get closeCode() {
        return this.#closeCode;
    }

    get reason() {
        return this.#reason;
    }
}

function closedError() {
    return new DOMException('WebSocket closed', 'InvalidStateError');
}

function extractCloseInfo(reason) {
    if (reason instanceof WebSocketError) {
        return {
            code: reason.closeCode ?? 1000,
            reason: reason.reason
        };
    }

    return { code: 1000, reason: '' };
}

class WebSocketStream {
    #ws;
    #opened;
    #closed;
    #url;
    #closeInfo = null;

    constructor(url, options = {}) {
        core.markUncloneable(this);

        let urlStr;

        try {
            urlStr = new URL(url).toString();
        } catch (_) {
            // Ignore, will throw right after.
        }

        if (!urlStr) {
            throw new DOMException(`The URL '${url}' is not valid.`, 'SyntaxError');
        }

        this.#url = urlStr;

        const protocols = options.protocols;
        const headers = options.headers || [];
        const signal = options.signal;

        if (signal && signal.aborted) {
            const error = signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');

            this.#opened = Promise.reject(error);
            this.#closed = Promise.reject(error);
            this.#opened.catch(() => {});
            this.#closed.catch(() => {});

            return;
        }

        const opened = Promise.withResolvers();
        const closed = Promise.withResolvers();
        let openedSettled = false;
        let closedSettled = false;
        let errorMessage;

        this.#opened = opened.promise;
        this.#closed = closed.promise;
        // As for the closed promise of a reader: who does not use it sees the error
        // on the streams, so it is not an unhandled rejection.
        this.#closed.catch(() => {});

        const wsOptions = {
            headers,
            protocols
        };

        const ws = new WebSocket(urlStr, wsOptions);

        ws.binaryType = 'arraybuffer';
        this.#ws = ws;

        const self = this;

        let readableController;
        let writableController;

        const readable = new ReadableStream({
            start(controller) {
                readableController = controller;
            },
            cancel(reason) {
                const info = extractCloseInfo(reason);

                self.#closeSocket(info.code, info.reason);
            }
        });

        const writable = new WritableStream({
            start(controller) {
                writableController = controller;
            },
            write(chunk) {
                if (ws.readyState !== WebSocket.OPEN) {
                    throw closedError();
                }

                ws.send(chunk);
            },
            close() {
                self.#closeSocket();
            },
            abort(reason) {
                const info = extractCloseInfo(reason);

                self.#closeSocket(info.code, info.reason);
            }
        });

        // Helper to clean up the abort signal listener.
        let onAbort;

        function removeAbortListener() {
            if (signal && onAbort) {
                signal.removeEventListener('abort', onAbort);
                onAbort = null;
            }
        }

        ws.addEventListener('open', () => {
            if (openedSettled) {
                return;
            }

            openedSettled = true;
            removeAbortListener();
            opened.resolve({
                readable,
                writable,
                extensions: ws.extensions || '',
                protocol: ws.protocol || ''
            });
        });

        ws.addEventListener('message', event => {
            try {
                if (typeof event.data === 'string') {
                    readableController.enqueue(event.data);
                } else {
                    readableController.enqueue(new Uint8Array(event.data));
                }
            } catch (_) {
                // Stream already closed or errored.
            }
        });

        ws.addEventListener('error', event => {
            errorMessage = event.message ? `WebSocket error: ${event.message}` : 'WebSocket error';

            if (!openedSettled) {
                openedSettled = true;
                opened.reject(new WebSocketError(errorMessage));
            }

            removeAbortListener();
        });

        ws.addEventListener('close', event => {
            removeAbortListener();

            const code = event.code;
            const reason = event.reason || '';
            const validCode = code === 1000 || (code >= 3000 && code <= 4999);
            const wsError = new WebSocketError(errorMessage, validCode ? { closeCode: code, reason } : {});

            if (!openedSettled) {
                // Connection never established.
                openedSettled = true;
                opened.reject(wsError);

                if (!closedSettled) {
                    closedSettled = true;
                    closed.reject(wsError);
                }

                try {
                    readableController.error(wsError);
                } catch (_) {
                    // Already closed or errored.
                }

                try {
                    writableController.error(wsError);
                } catch (_) {
                    // Already closed or errored.
                }

                return;
            }

            if (errorMessage !== undefined) {
                // Unclean close: error both streams, reject closed.
                try {
                    readableController.error(wsError);
                } catch (_) {
                    // Already closed or errored.
                }

                try {
                    writableController.error(wsError);
                } catch (_) {
                    // Already closed or errored.
                }

                if (!closedSettled) {
                    closedSettled = true;
                    closed.reject(wsError);
                }
            } else {
                // Clean close: close readable, error writable, resolve closed.
                try {
                    readableController.close();
                } catch (_) {
                    // Already closed or errored.
                }

                try {
                    writableController.error(closedError());
                } catch (_) {
                    // Already closed or errored.
                }

                if (!closedSettled) {
                    closedSettled = true;
                    // If we closed it, use the close info we explicitly sent rather
                    // than what the server echoed back, since server behavior varies
                    // across platforms.
                    closed.resolve(self.#closeInfo ?? { closeCode: code, reason });
                }
            }
        });

        if (signal) {
            onAbort = () => {
                const error = signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');

                if (!openedSettled) {
                    openedSettled = true;
                    opened.reject(error);
                }

                self.#closeSocket(1000);

                try {
                    readableController.error(error);
                } catch (_) {
                    // Already closed or errored.
                }

                try {
                    writableController.error(error);
                } catch (_) {
                    // Already closed or errored.
                }

                if (!closedSettled) {
                    closedSettled = true;
                    closed.reject(error);
                }
            };

            signal.addEventListener('abort', onAbort, { once: true });
        }
    }

    get url() {
        return this.#url;
    }

    get opened() {
        return this.#opened;
    }

    get closed() {
        return this.#closed;
    }

    close(options = {}) {
        let closeCode = options.closeCode;
        const reason = `${options.reason || ''}`;

        if (closeCode !== undefined) {
            if (closeCode !== 1000 && !(closeCode >= 3000 && closeCode <= 4999)) {
                throw new DOMException(
                    `The close code must be either 1000, or between 3000 and 4999. ${closeCode} is neither.`,
                    'InvalidAccessError'
                );
            }
        }

        if (reason) {
            const encoder = new TextEncoder();

            if (encoder.encode(reason).byteLength > 123) {
                throw new DOMException('reason must be no longer than 123 bytes', 'SyntaxError');
            }

            if (closeCode === undefined) {
                closeCode = 1000;
            }
        }

        this.#closeSocket(closeCode, reason);
    }

    #closeSocket(closeCode, reason = '') {
        const ws = this.#ws;

        // There is none if the signal was aborted from the start.
        if (ws?.readyState !== WebSocket.OPEN && ws?.readyState !== WebSocket.CONNECTING) {
            return;
        }

        // Without a code the Close frame has none, which is reported as 1005.
        this.#closeInfo = { closeCode: closeCode ?? 1005, reason };
        ws.close(closeCode, reason);
    }
}

Object.defineProperty(globalThis, 'WebSocketError', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: WebSocketError
});

Object.defineProperty(globalThis, 'WebSocketStream', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: WebSocketStream
});
