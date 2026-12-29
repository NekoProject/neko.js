import core from 'tjs:internal/core';
import path from 'tjs:internal/path';

import { flattenParts, getBlobParts } from './blob.js';
import { defineEventAttribute, fireEvent, hasListeners, reportException } from './event-target';
import { postMessageWithTransfer, DELIVER_ERROR, DELIVER_MESSAGE_ERROR } from './message-channel.js';
import { getObjectURL } from './url.js';

const _Worker = core.Worker;

function blobTextSync(blob) {
    if (!(blob instanceof Blob)) {
        return undefined;
    }

    // One for all parts, because a character can be split between two of them.
    const decoder = new TextDecoder();
    const partsStr = [];

    for (const part of flattenParts(getBlobParts(blob))) {
        partsStr.push(decoder.decode(part, { stream: true }));
    }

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
        core.markUncloneable(this);

        let source;
        let url;

        try {
            url = new URL(specifier);
        } catch (_) {
            // specifier is not an url
        }

        if (url && url.protocol === 'blob:') {
            specifier = url.href;
            source = blobTextSync(getObjectURL(specifier));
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
                    fireEvent(this, new ErrorEvent('error', { message: error.message, error }));
                } else {
                    reportException(error);
                }

                return;
            }

            if (kind === DELIVER_MESSAGE_ERROR) {
                fireEvent(this, new MessageEvent('messageerror', {}));

                return;
            }

            fireEvent(this, new MessageEvent('message', { data, ports }));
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
