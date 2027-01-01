import core from 'tjs:internal/core';

import { registerCloneable } from './cloneable.js';

// 64 KiB (same size chrome slice theirs blob into Uint8array's)
const POOL_SIZE = 65536;

// A Blob with at most this many parts is not nested in another one, which takes its parts
// instead. Structured clone is recursive, so it fails for Blobs that are nested too deep, and
// a program that appends piece by piece now adds a level only once in so many pieces. Without
// a limit, that program would take quadratic time, and new Blob([ blob, blob ]) in a loop
// exponential memory.
//
// A slice is nested too if one of its parts is a view on a part of a buffer. writeBlob()
// replaces such a view with a copy of its bytes, in each Blob that has it, so many Blobs with
// the same slice would each keep a copy.
const MAX_COPIED_PARTS = 64;
const { isView } = ArrayBuffer;

// For structured clone, which must not run user code: see cloneable.js.
const { apply, construct, getOwnPropertyDescriptor, getPrototypeOf } = Reflect;
const SavedUint8Array = Uint8Array;
const typedArrayPrototype = getPrototypeOf(Uint8Array.prototype);
const getBuffer = getOwnPropertyDescriptor(typedArrayPrototype, 'buffer').get;
const getViewLength = getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength').get;
const getBufferLength = getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get;

const kRestore = Symbol('kRestore');

// Internal helpers for trusted polyfills (e.g. Worker) that need to read raw
// parts, or the size that a subclass cannot override. Module-private — installed
// by the class static block so they can reach the private fields. User code
// cannot reach these.
let getBlobParts;
let getBlobSize;

// What makes a Blob a File. It is kept here so that restoreBlob() can make a File without
// its constructor, whose super() calls whatever a program made the prototype of File.
let getFileInfo;
let setFileInfo;

let writeBlob;

/** Make a Blob from the data of writeBlob(), or a File if that is `newTarget`. */
const restoreBlob = (data, newTarget) => construct(Blob, [ kRestore, data ], newTarget);

const isPartOfBuffer = part => isView(part) && part.byteLength !== part.buffer.byteLength;

/**
 * The parts of a Blob and of all Blobs in it. This is not recursive, because Blobs can be
 * nested deeper than the call stack allows.
 *
 * @param {(Blob | Uint8Array)[]} parts
 * @returns {IterableIterator<Uint8Array>}
 */
function * flattenParts (parts) {
    const stack = [ parts.values() ];

    while (stack.length) {
        const { value: part, done } = stack.at(-1).next();

        if (done) {
            stack.pop();
        } else if (isView(part)) {
            yield part;
        } else {
            stack.push(getBlobParts(part).values());
        }
    }
}

/**
 * @param {(Blob | Uint8Array)[]} parts
 * @returns {AsyncIterableIterator<Uint8Array>}
 */
async function * toIterator (parts) {
    for (const part of flattenParts(parts)) {
        let position = part.byteOffset;
        const end = part.byteOffset + part.byteLength;

        while (position !== end) {
            const size = Math.min(end - position, POOL_SIZE);
            const chunk = new Uint8Array(part.buffer, position, size).slice();

            position += chunk.byteLength;
            yield chunk;
        }
    }
}

/**
 * `[Clamp] long long` in Web IDL: the nearest integer, and the even one of two
 * that are equally near. It isn't clamped here, each caller has its own limits.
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
                if (element.#parts.length <= MAX_COPIED_PARTS && !element.#parts.some(isPartOfBuffer)) {
                    this.#size += element.#size;
                    this.#parts.push(...element.#parts);

                    continue;
                }

                part = element;
            } else {
                part = encoder.encode(`${element}`);
            }

            const size = Blob.#sizeOf(part);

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

        for (const part of flattenParts(this.#parts)) {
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
        return this.#read().buffer;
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
    // built on arrayBuffer(). Like text(), it must not use size and stream(),
    // which a subclass can override.
    #read () {
        const data = new Uint8Array(this.#size);
        let offset = 0;

        for (const part of flattenParts(this.#parts)) {
            data.set(part, offset);
            offset += part.length;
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
    slice (start = 0, end = this.#size, type = '') {
        const size = this.#size;

        start = toClampedInteger(start);
        end = toClampedInteger(end);

        const relativeStart = start < 0 ? Math.max(size + start, 0) : Math.min(start, size);
        const relativeEnd = end < 0 ? Math.max(size + end, 0) : Math.min(end, size);
        const span = Math.max(relativeEnd - relativeStart, 0);
        const blob = new Blob([], { type: `${type}` });

        if (span) {
            blob.#size = span;
            blob.#parts = this.#partsBetween(relativeStart, relativeEnd);
        }

        return blob;
    }

    // Blobs that are completely between them are kept as they are. Like flattenParts(), this
    // must not be recursive.
    #partsBetween (start, end) {
        const result = [];
        const stack = [ this.#parts.values() ];
        let position = 0;

        while (position < end) {
            const { value: part, done } = stack.at(-1).next();

            if (done) {
                stack.pop();
                continue;
            }

            const size = Blob.#sizeOf(part);
            const from = Math.max(start - position, 0);
            const to = Math.min(end - position, size);

            if (from < size && to - from < size) {
                if (!isView(part)) {
                    stack.push(part.#parts.values());
                    continue;
                }

                result.push(part.subarray(from, to));
            } else if (from < size) {
                result.push(part);
            }

            position += size;
        }

        return result;
    }

    // Not the size property of a Blob, which a subclass can replace.
    static #sizeOf (part) {
        return isView(part) ? part.byteLength : part.#size;
    }

    get [Symbol.toStringTag] () {
        return 'Blob';
    }

    static {
        getBlobParts = blob => blob.#parts;
        getBlobSize = blob => blob.#size;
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

export {
    flattenParts,
    getBlobParts,
    getBlobSize,
    getFileInfo,
    setFileInfo,
    toClampedInteger,
    toIterator,
    writeBlob,
    restoreBlob
};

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
