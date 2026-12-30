import core from 'tjs:internal/core';
import {
    ByteLengthQueuingStrategy,
    CountQueuingStrategy,
    ReadableByteStreamController,
    ReadableStream,
    ReadableStreamBYOBReader,
    ReadableStreamBYOBRequest,
    ReadableStreamDefaultController,
    ReadableStreamDefaultReader,
    TransformStream,
    TransformStreamDefaultController,
    WritableStream,
    WritableStreamDefaultController,
    WritableStreamDefaultWriter
} from 'web-streams-polyfill';

import { registerCloneable } from './cloneable.js';

// What an entry of a transfer list becomes on the other side; mirrors mod_channel.c
// TRANSFER_*.
export const TRANSFER_PORT = 0;
const TRANSFER_READABLE = 1;
const TRANSFER_WRITABLE = 2;
const TRANSFER_TRANSFORM = 3;

// Delivery kind passed to the native port's start() callback; mirrors mod_channel.c
// CHANNEL_DELIVER_*.
const DELIVER_MESSAGE = 0;

const kNames = [ 'MessagePort', 'ReadableStream', 'WritableStream', 'TransformStream' ];

// Puts a private field on a stream, whose class is not ours. A Proxy of the stream and an
// object that inherits from it don't have the field, and looking for it runs no user code.
class Brand extends class {
    constructor(stream) {
        return stream;
    }
} {
    #type;

    constructor(stream, type) {
        super(stream);
        this.#type = type;
    }

    static typeOf(object) {
        return #type in object ? object.#type : undefined;
    }
}

// Streams must also work if the program breaks these.
const { defineProperty } = Object;
const { apply } = Reflect;

// The library also creates streams without a constructor, for tee() and TransformStream. But
// it sets one field on every stream that it creates, to recognize it again.
function track(proto, field, type) {
    defineProperty(proto, field, {
        set(value) {
            core.markUncloneable(this);
            new Brand(this, type);
            defineProperty(this, field, { configurable: true, enumerable: true, writable: true, value });
        }
    });
}

track(ReadableStream.prototype, '_readableStreamController', TRANSFER_READABLE);
track(WritableStream.prototype, '_writableStreamController', TRANSFER_WRITABLE);
track(TransformStream.prototype, '_transformStreamController', TRANSFER_TRANSFORM);

// A stream of the transfer list is not written, so it doesn't get here.
registerCloneable(object => {
    const type = Brand.typeOf(object);

    if (type !== undefined) {
        throw new TypeError(`${kNames[type]} object must be in the transfer list`);
    }
});

// The program can replace the ones of the prototypes.
const { pipeTo } = ReadableStream.prototype;
const { get: isReadableLocked } = Object.getOwnPropertyDescriptor(ReadableStream.prototype, 'locked');
const { get: isWritableLocked } = Object.getOwnPropertyDescriptor(WritableStream.prototype, 'locked');

// The ends of channels that must not be collected, because the program can still notice what
// arrives there.
const activeChannels = new Set();
const noTransfer = [];

/**
 * One end of the channel between a stream that was transferred and the one that the receiver
 * got for it.
 */
class StreamChannel {
    #handle;
    #isOriginal;
    #onMessage;
    #onError;
    #locked = false;
    #waiting = false;
    #closed = false;

    constructor(handle, isOriginal, onMessage, onError) {
        this.#handle = handle;
        this.#isOriginal = isOriginal;
        this.#onMessage = onMessage;
        this.#onError = onError;

        // As in Node.js, the streams are not told that the other side is gone. The garbage collector
        // can be the reason for it, and must not change what a program does.
        handle.onEnded(() => this.close());
        handle.start((data, _ports, kind) => this.#deliver(data, kind));
        handle.unref();
        this.#pin();
    }

    #pin() {
        if (!this.#closed && (this.#isOriginal || this.#locked || this.#waiting)) {
            activeChannels.add(this);
        } else {
            activeChannels.delete(this);
        }
    }

    /** The program can hold only a promise of a reader or writer, which doesn't refer to the stream. */
    set locked(locked) {
        this.#locked = locked;
        this.#pin();
    }

    post(type, value) {
        if (!this.#closed) {
            this.#handle.postMessage({ type, value }, noTransfer, noTransfer, noTransfer, noTransfer);
        }
    }

    /** Post the last message. Throws if `value` can't be cloned; the other side gets that error. */
    end(type, value) {
        try {
            this.post(type, value);
        } catch (error) {
            try {
                this.post('error', error);
            } catch {
                // As in the standard, the other side is not told.
            }

            throw error;
        } finally {
            this.close();
        }
    }

    close() {
        this.#closed = true;
        this.#handle.close();
        this.#pin();
    }

    /** The program waits for the other side, so the event loop has to go on. */
    set waiting(waiting) {
        if (this.#isOriginal || this.#closed) {
            return;
        }

        this.#waiting = waiting;
        this.#pin();

        if (waiting) {
            this.#handle.ref();
        } else {
            this.#handle.unref();
        }
    }

    #deliver(data, kind) {
        if (kind !== DELIVER_MESSAGE) {
            const error = new DOMException('A chunk could not be read', 'DataCloneError');

            this.end('error', error);
            this.#onError(error);

            return;
        }

        this.#onMessage(data.type, data.value);
    }
}

// `field` is where the library keeps the reader or writer that a stream is locked to.
function watchLock(stream, field, channel) {
    let value = stream[field];

    defineProperty(stream, field, {
        configurable: true,
        enumerable: true,
        get: () => value,
        set(newValue) {
            value = newValue;
            channel.locked = value !== undefined;
        }
    });

    return stream;
}

// SetUpCrossRealmTransformReadable of the Streams Standard.
function readableFrom(handle, isOriginal) {
    let controller;

    const channel = new StreamChannel(handle, isOriginal, (type, value) => {
        switch (type) {
            case 'chunk':
                channel.waiting = false;
                controller.enqueue(value);
                break;

            case 'close':
                channel.close();
                controller.close();
                break;

            case 'error':
                channel.close();
                controller.error(value);
                break;
        }
    }, error => controller.error(error));

    const stream = new ReadableStream({
        start(c) {
            controller = c;
        },
        pull() {
            channel.waiting = true;
            channel.post('pull');
        },
        cancel(reason) {
            channel.end('error', reason);
        }
    }, { highWaterMark: 0 });

    return watchLock(stream, '_reader', channel);
}

// SetUpCrossRealmTransformWritable of the Streams Standard.
function writableTo(handle, isOriginal) {
    let controller;
    // Resolved while the other side wants a chunk, and once there is an error.
    let ready = Promise.withResolvers();

    const channel = new StreamChannel(handle, isOriginal, (type, value) => {
        if (type === 'pull') {
            channel.waiting = false;
        } else {
            channel.close();
            controller.error(value);
        }

        ready.resolve();
    }, error => {
        controller.error(error);
        ready.resolve();
    });

    const stream = new WritableStream({
        start(c) {
            controller = c;
        },
        async write(chunk) {
            channel.waiting = true;
            await ready.promise;
            ready = Promise.withResolvers();

            try {
                channel.post('chunk', chunk);
            } catch (error) {
                channel.end('error', error);

                throw error;
            }
        },
        close() {
            channel.end('close');
        },
        abort(reason) {
            channel.end('error', reason);
        }
    });

    return watchLock(stream, '_writer', channel);
}

async function pipe(readable, writable) {
    try {
        await apply(pipeTo, readable, [ writable ]);
    } catch {
        // Both sides already have the error.
    }
}

export function getStreamType(object) {
    return typeof object === 'object' && object !== null ? Brand.typeOf(object) : undefined;
}

/** The streams that are transferred together with this one. */
export function getSides(stream, type) {
    return type === TRANSFER_TRANSFORM ? [ stream._readable, stream._writable ] : undefined;
}

export function isLocked(stream, type) {
    switch (type) {
        case TRANSFER_READABLE: return apply(isReadableLocked, stream, []);
        case TRANSFER_WRITABLE: return apply(isWritableLocked, stream, []);
        default: return false;
    }
}

/** Connect a stream to the one that the receiver gets for it. */
export function sendStream(stream, type, handle) {
    if (type === TRANSFER_READABLE) {
        pipe(stream, writableTo(handle, true));
    } else {
        pipe(readableFrom(handle, true), stream);
    }
}

/** Create the stream that the receiver gets. */
export function receiveStream(type, handleOrReadable, writable) {
    switch (type) {
        case TRANSFER_READABLE: return readableFrom(handleOrReadable, false);
        case TRANSFER_WRITABLE: return writableTo(handleOrReadable, false);

        default: {
            const stream = Object.create(TransformStream.prototype);

            stream._readable = handleOrReadable;
            stream._writable = writable;
            stream._transformStreamController = undefined;

            return stream;
        }
    }
}

const classes = {
    ReadableStream,
    ReadableStreamDefaultController,
    ReadableByteStreamController,
    ReadableStreamBYOBRequest,
    ReadableStreamDefaultReader,
    ReadableStreamBYOBReader,
    WritableStream,
    WritableStreamDefaultController,
    WritableStreamDefaultWriter,
    ByteLengthQueuingStrategy,
    CountQueuingStrategy,
    TransformStream,
    TransformStreamDefaultController
};

for (const [ name, value ] of Object.entries(classes)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
