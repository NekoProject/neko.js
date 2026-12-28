import core from 'tjs:internal/core';

import { registerCloneable } from './cloneable.js';

// 64 KiB (same size chrome slice theirs blob into Uint8array's)
const POOL_SIZE = 65536;
const { isView } = ArrayBuffer;

// For structured clone, which must not run user code: see cloneable.js.
const { apply, construct, getOwnPropertyDescriptor, getPrototypeOf } = Reflect;
const SavedUint8Array = Uint8Array;
const typedArrayPrototype = getPrototypeOf(Uint8Array.prototype);
const getBuffer = getOwnPropertyDescriptor(typedArrayPrototype, 'buffer').get;
const getViewLength = getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength').get;
const getBufferLength = getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get;

const kRestore = Symbol('kRestore');

// Internal helper for trusted polyfills (e.g. Worker) that need to read raw
// parts. Module-private — installed by the class static block so it can reach
// the #parts private field. User code cannot reach this.
let getBlobParts;

// What makes a Blob a File. It is kept here so that restoreBlob() can make a File without
// its constructor, whose super() calls whatever a program made the prototype of File.
let getFileInfo;
let setFileInfo;

let writeBlob;

/** Make a Blob from the data of writeBlob(), or a File if that is `newTarget`. */
const restoreBlob = (data, newTarget) => construct(Blob, [ kRestore, data ], newTarget);

/**
 * @param {(Blob | Uint8Array)[]} parts
 * @returns {AsyncIterableIterator<Uint8Array>}
 */
async function * toIterator (parts) {
    for (const part of parts) {
        if (isView(part)) {
            let position = part.byteOffset;
            const end = part.byteOffset + part.byteLength;

            while (position !== end) {
                const size = Math.min(end - position, POOL_SIZE);
                const chunk = new Uint8Array(part.buffer, position, size).slice();

                position += chunk.byteLength;
                yield chunk;
            }
        } else {
            yield * part.stream();
        }
    }
}

/**
 * `[Clamp] long long` in Web IDL: the nearest integer, and the even one of two
 * that are equally near. It isn't clamped here, slice() limits it to the size.
 */
function toClampedInteger (value) {
    const number = +value;

    if (Number.isNaN(number)) {
        return 0;
    }

    const floor = Math.floor(number);
    const fraction = number - floor;

    return fraction > 0.5 || (fraction === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
}

class Blob {
    /** @type {Array.<(Blob|Uint8Array)>} */
    #parts = [];
    #type = '';
    #size = 0;
    #endings = 'transparent';
    /** @type {{ name: string, lastModified: number } | undefined} */
    #file;

    /**
     * The Blob() constructor returns a new Blob object. The content
     * of the blob consists of the concatenation of the values given
     * in the parameter array.
     *
     * @param {*} blobParts
     * @param {{ type?: string, endings?: string }} [options]
     */
    constructor (blobParts = [], options = {}) {
        core.markCloneable(this);

        if (blobParts === kRestore) {
            this.#parts = options.parts;
            this.#size = options.size;
            this.#type = options.type;
            this.#file = options.file;

            return;
        }

        if (typeof blobParts !== 'object' || blobParts === null) {
            throw new TypeError('Failed to construct \'Blob\': The provided value cannot be converted to a sequence.');
        }

        if (typeof blobParts[Symbol.iterator] !== 'function') {
            throw new TypeError('Failed to construct \'Blob\': The object must have a callable @@iterator property.');
        }

        if (typeof options !== 'object' && typeof options !== 'function') {
            throw new TypeError('Failed to construct \'Blob\': parameter 2 cannot convert to dictionary.');
        }

        if (options === null) {
            options = {};
        }


        const encoder = new TextEncoder();

        for (const element of blobParts) {
            let part;

            if (isView(element)) {
                part = new Uint8Array(element.buffer, element.byteOffset, element.byteLength).slice();
            } else if (element instanceof ArrayBuffer || element instanceof SharedArrayBuffer) {
                // The standard has no SharedArrayBuffer here, but Node takes one.
                part = new Uint8Array(element).slice();
            } else if (element instanceof Blob) {
                part = element;
            } else {
                part = encoder.encode(`${element}`);
            }

            const size = isView(part) ? part.byteLength : part.size;

            // Avoid pushing empty parts into the array to better GC them
            if (size) {
                this.#size += size;
                this.#parts.push(part);
            }
        }

        this.#endings = `${options.endings === undefined ? 'transparent' : options.endings}`;
        const type = options.type === undefined ? '' : String(options.type);

        this.#type = /^[\x20-\x7E]*$/.test(type) ? type.toLowerCase() : '';
    }

    /**
     * The Blob interface's size property returns the
     * size of the Blob in bytes.
     */
    get size () {
        return this.#size;
    }

    /**
     * The type property of a Blob object returns the MIME type of the file.
     */
    get type () {
        return this.#type;
    }

    /**
     * The text() method in the Blob interface returns a Promise
     * that resolves with a string containing the contents of
     * the blob, interpreted as UTF-8.
     *
     * @return {Promise<string>}
     */
    async text () {
        // More optimized than using this.arrayBuffer()
        // that requires twice as much ram
        const decoder = new TextDecoder();
        const partsStr = [];

        for await (const part of this.stream()) {
            partsStr.push(decoder.decode(part, { stream: true }));
        }

        // Remaining
        partsStr.push(decoder.decode());

        return partsStr.join('');
    }

    /**
     * The arrayBuffer() method in the Blob interface returns a
     * Promise that resolves with the contents of the blob as
     * binary data contained in an ArrayBuffer.
     *
     * @return {Promise<ArrayBuffer>}
     */
    async arrayBuffer () {
        const { buffer } = await this.#read();

        return buffer;
    }

    /**
     * The bytes() method in the Blob interface returns a Promise
     * that resolves with the contents of the blob in a Uint8Array.
     *
     * @return {Promise<Uint8Array>}
     */
    async bytes () {
        return this.#read();
    }

    // Not bytes() itself, which a caller may have replaced with a polyfill
    // built on arrayBuffer().
    async #read () {
        const data = new Uint8Array(this.size);
        let offset = 0;

        for await (const chunk of this.stream()) {
            data.set(chunk, offset);
            offset += chunk.length;
        }

        return data;
    }

    stream () {
        const it = toIterator(this.#parts);

        return new ReadableStream({
            type: 'bytes',
            async pull (ctrl) {
                const chunk = await it.next();

                if (chunk.done) {
                    ctrl.close();
                    // A BYOB read that waits only ends once it is answered.
                    ctrl.byobRequest?.respond(0);
                } else {
                    ctrl.enqueue(chunk.value);
                }
            },

            async cancel () {
                await it.return();
            }
        });
    }

    /**
     * The Blob interface's slice() method creates and returns a
     * new Blob object which contains data from a subset of the
     * blob on which it's called.
     *
     * @param {number} [start]
     * @param {number} [end]
     * @param {string} [type]
     */
    slice (start = 0, end = this.size, type = '') {
        const { size } = this;

        start = toClampedInteger(start);
        end = toClampedInteger(end);

        let relativeStart = start < 0 ? Math.max(size + start, 0) : Math.min(start, size);
        let relativeEnd = end < 0 ? Math.max(size + end, 0) : Math.min(end, size);

        const span = Math.max(relativeEnd - relativeStart, 0);
        const parts = this.#parts;
        const blobParts = [];
        let added = 0;

        for (const part of parts) {
            // don't add the overflow to new blobParts
            if (added >= span) {
                break;
            }

            const size = isView(part) ? part.byteLength : part.size;

            if (relativeStart && size <= relativeStart) {
                // Skip the beginning and change the relative
                // start & end position as we skip the unwanted parts
                relativeStart -= size;
                relativeEnd -= size;
            } else {
                let chunk;

                if (isView(part)) {
                    chunk = part.subarray(relativeStart, Math.min(size, relativeEnd));
                    added += chunk.byteLength;
                } else {
                    chunk = part.slice(relativeStart, Math.min(size, relativeEnd));
                    added += chunk.size;
                }

                relativeEnd -= size;
                blobParts.push(chunk);
                relativeStart = 0; // All next sequential parts should start at 0
            }
        }

        const blob = new Blob([], { type: `${type}` });

        blob.#size = span;
        blob.#parts = blobParts;

        return blob;
    }

    get [Symbol.toStringTag] () {
        return 'Blob';
    }

    static {
        getBlobParts = blob => blob.#parts;
        getFileInfo = object => (#file in object ? object.#file : undefined);

        setFileInfo = (blob, info) => {
            blob.#file = info;
        };

        writeBlob = object => {
            if (!(#parts in object)) {
                return undefined;
            }

            const parts = object.#parts;

            // All of a buffer is written, also for a view on a small part of it.
            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];

                if (!isView(part)) {
                    continue;
                }

                const buffer = apply(getBuffer, part, []);

                if (apply(getViewLength, part, []) !== apply(getBufferLength, buffer, [])) {
                    parts[i] = new SavedUint8Array(part);
                }
            }

            return { parts, size: object.#size, type: object.#type, file: object.#file };
        };
    }
}

registerCloneable(writeBlob, data => restoreBlob(data, Blob));

export { getBlobParts, getFileInfo, setFileInfo, writeBlob, restoreBlob };

Object.defineProperties(Blob.prototype, {
    size: { enumerable: true },
    type: { enumerable: true },
    slice: { enumerable: true }
});

Object.defineProperty(globalThis, 'Blob', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: Blob
});
