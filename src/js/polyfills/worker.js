import core from 'tjs:internal/core';
import path from 'tjs:internal/path';

import { getBlobParts } from './blob.js';
import { defineEventAttribute, hasListeners, reportException } from './event-target';
import { createPort, postMessageWithTransfer, DELIVER_ERROR, DELIVER_MESSAGE_ERROR } from './message-channel.js';
import { getObjectURL } from './url.js';

const _Worker = core.Worker;

function blobTextSync(blob) {
    if (!(blob instanceof Blob)) {
        return undefined;
    }

    // Inner blobs share it, because a character can be split between two of them.
    const decoder = new TextDecoder();
    const partsStr = [];

    const decodeParts = blob => {
        for (const part of getBlobParts(blob)) {
            if (part instanceof Blob) {
                decodeParts(part);
            } else {
                partsStr.push(decoder.decode(part, { stream: true }));
            }
        }
    };

    decodeParts(blob);
    partsStr.push(decoder.decode());

    return partsStr.join('');
}

/** Undo what worker_error_to_obj() in worker.c did to an error. */
function errorFromWorker({ message, name, stack, cause }) {
    const error = new Error(message, cause && { cause: errorFromWorker(cause) });

    if (name) {
        error.name = name;
    }

    // Not the stack of this function, if a worker threw something without one.
    error.stack = stack ?? '';

    return error;
}

class Worker extends EventTarget {
    #worker;
    #handle;

    constructor(specifier) {
        super();

        let source;
        let url;

        try {
            url = new URL(specifier);
        } catch (_) {
            // specifier is not an url
        }

        if (url && url.protocol === 'blob:') {
            const blob = getObjectURL(specifier);

            source = blobTextSync(blob);
        } else if (!/^(?:file|https?):\/\//i.test(specifier)) {
            specifier = path.resolve(String(specifier));
        }

        const worker = new _Worker(specifier, source);
        const handle = worker.messagePipe;

        // The Worker always listens (start() is not gated on a 'message' handler).
        handle.start((data, ports, kind) => {
            if (kind === DELIVER_ERROR) {
                const error = errorFromWorker(data);

                // As in Node.js, an error that nothing listens for is an uncaught one here.
                if (hasListeners(this, 'error')) {
                    this.dispatchEvent(new ErrorEvent('error', { message: error.message, error }));
                } else {
                    reportException(error);
                }

                return;
            }

            if (kind === DELIVER_MESSAGE_ERROR) {
                this.dispatchEvent(new MessageEvent('messageerror', {}));

                return;
            }

            this.dispatchEvent(new MessageEvent('message', { data, ports: ports?.map(createPort) }));
        });

        this.#worker = worker;
        this.#handle = handle;
    }

    postMessage(message, transferOrOptions) {
        postMessageWithTransfer(this.#handle, message, transferOrOptions, null);
    }

    terminate() {
        this.#worker.terminate();
    }

    [Symbol.dispose]() {
        this.#worker.terminate();
    }

    get [Symbol.toStringTag]() {
        return 'Worker';
    }
}

const workerProto = Worker.prototype;

defineEventAttribute(workerProto, 'message');
defineEventAttribute(workerProto, 'messageerror');
defineEventAttribute(workerProto, 'error');

Object.defineProperty(globalThis, 'Worker', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: Worker
});
