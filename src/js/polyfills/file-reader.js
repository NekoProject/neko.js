import core from 'tjs:internal/core';

import { defineEventAttribute, fireEvent } from './event-target.js';

// Adapted from: https://github.com/denoland/deno/blob/main/ext/web/10_filereader.js

// Events come in tasks of their own. fireEvent() runs the microtasks after each listener,
// so events sent from those would reach the first listener before the second one has seen the
// event they follow.
function nextTask() {
    const { promise, resolve } = Promise.withResolvers();

    setTimeout(resolve, 0);

    return promise;
}

class FileReader extends EventTarget {
    static EMPTY = 0;
    static LOADING = 1;
    static DONE = 2;

    EMPTY = 0;
    LOADING = 1;
    DONE = 2;

    #error = null;
    #reader = null; // of the read in progress
    #result = null;
    #readyState = 0;

    constructor() {
        super();
        core.markUncloneable(this);
    }

    get error() {
        return this.#error;
    }

    get result() {
        return this.#result;
    }

    get readyState() {
        return this.#readyState;
    }

    abort() {
        if (this.#readyState === this.EMPTY || this.#readyState === this.DONE) {
            this.#result = null;

            return;
        }

        this.#readyState = this.DONE;
        this.#result = null;
        this.#reader = null;

        this.dispatchEvent(new ProgressEvent('abort', {}));

        // A new load might be triggered in the event handler.

        if (this.#readyState !== this.LOADING) {
            this.dispatchEvent(new ProgressEvent('loadend', {}));
        }
    }

    readAsArrayBuffer(blob) {
        this.#readOperation(blob, bytes => bytes.buffer);
    }

    readAsDataURL(blob) {
        this.#readOperation(blob, bytes => {
            const mediaType = blob.type || 'application/octet-stream';

            return `data:${mediaType};base64,${bytes.toBase64()}`;
        });
    }

    readAsText(blob, encoding='utf-8') {
        this.#readOperation(blob, bytes => new TextDecoder(encoding).decode(bytes));
    }

    #readOperation(blob, packageData) {
        if (this.#readyState === this.LOADING) {
            throw new DOMException('Invalid FileReader state', 'InvalidStateError');
        }

        // First, because it throws if this is not a Blob.
        const reader = blob.stream().getReader();

        this.#readyState = this.LOADING;
        this.#result = null;
        this.#error = null;
        this.#reader = reader;

        this.#read(reader, blob.size, packageData);
    }

    async #read(reader, total, packageData) {
        let loaded = 0;
        let result = null;
        let error = null;

        const fire = type => {
            fireEvent(this, new ProgressEvent(type, { lengthComputable: true, loaded, total }));
        };

        // Whether abort() was called, after which a listener may have started another read.
        const isAborted = () => this.#reader !== reader;

        await nextTask();

        if (isAborted()) {
            return;
        }

        fire('loadstart');

        try {
            const bytes = new Uint8Array(total);

            for (;;) {
                const { done, value } = await reader.read();

                if (done) {
                    break;
                }

                bytes.set(value, loaded);
                loaded += value.byteLength;

                await nextTask();

                if (isAborted()) {
                    return;
                }

                fire('progress');
            }

            result = packageData(bytes);
        } catch (e) {
            error = e;
        }

        await nextTask();

        if (isAborted()) {
            return;
        }

        this.#readyState = this.DONE;
        this.#result = result;
        this.#error = error;
        this.#reader = null;

        fire(error === null ? 'load' : 'error');

        // A new load might be triggered in the event handler.

        if (this.#readyState !== this.LOADING) {
            fire('loadend');
        }
    }
}

const proto = FileReader.prototype;

defineEventAttribute(proto, 'abort');
defineEventAttribute(proto, 'error');
defineEventAttribute(proto, 'load');
defineEventAttribute(proto, 'loadend');
defineEventAttribute(proto, 'loadstart');
defineEventAttribute(proto, 'progress');

Object.defineProperty(globalThis, 'FileReader', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: FileReader
});
