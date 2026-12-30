import core from 'tjs:internal/core';

import { registerCloneable } from './cloneable.js';
import { defineEventAttribute, fireEvent, hasListeners, observeListeners } from './event-target';
import { TRANSFER_PORT, getSides, getStreamType, isLocked, receiveStream, sendStream } from './streams.js';
import { weakRefTo } from './weak-objects.js';

// Guards the constructor: ports are only minted internally (MessageChannel or on
// receipt of a transferred port), never via `new MessagePort()`.
const kCtor = Symbol('kCtor');

// A port must stay alive while it can still get an event, even if user code keeps no
// reference to it: while it receives messages, or has a listener for 'close'.
const listeningPorts = new Set();

// Delivery kind passed to the native port's start() callback; mirrors
// mod_channel.c CHANNEL_DELIVER_*.
const DELIVER_MESSAGE_ERROR = 1;
const DELIVER_ERROR = 2;

/**
 * structuredClone() with a transfer list.
 *
 * @type {(value: any, transfer: object[]) => any}
 */
let cloneWithTransfer;

/**
 * Start a port that was never started. Unlike start(), this leaves one alone that has lost
 * its listeners since.
 *
 * @type {(port: MessagePort) => void}
 */
let startOnce;

const noTransfer = [];

function normalizeTransfer(transferOrOptions) {
    if (Array.isArray(transferOrOptions)) {
        return transferOrOptions;
    }

    if (transferOrOptions && typeof transferOrOptions === 'object') {
        return transferOrOptions.transfer;
    }
}

class MessagePort extends EventTarget {
    // The native MessagePort handle backing this port; null once detached.
    #handle;
    // start() was called, or `onmessage` was set.
    #started;
    // Messages are delivered. A started port that lost its last listener for them does not.
    #receiving;
    // The 'close' event was dispatched. Happens once, also if both sides are closed.
    #closed;

    constructor(token, handle) {
        if (token !== kCtor) {
            throw new TypeError('Illegal constructor');
        }

        super();

        core.markUncloneable(this);
        this.#handle = handle;
        this.#started = false;
        this.#receiving = false;
        this.#closed = false;

        observeListeners(this, MessagePort.#onListeners);

        // Weak, so that a port nobody listens on is freed with its last reference.
        const ref = weakRefTo(this);

        handle.onEnded(() => ref.deref()?.#dispatchClose());
    }

    postMessage(message, transferOrOptions) {
        if (!this.#handle) {
            throw new DOMException('The port is detached', 'InvalidStateError');
        }

        MessagePort.postMessageWithTransfer(this.#handle, message, transferOrOptions, this);
    }

    start() {
        if (!this.#handle || this.#closed) {
            return;
        }

        this.#started = true;
        MessagePort.#receive(this);
    }

    close() {
        const handle = this.#handle;

        if (handle) {
            MessagePort.#detach(this);
            handle.close();
        }
    }

    // As in Node.js, every port that stops working gets this event: one that is closed or
    // transferred, and one whose peer is closed. The last one keeps its handle: what it
    // posts is dropped, and it can still be transferred.
    #dispatchClose() {
        if (this.#closed) {
            return;
        }

        this.#closed = true;
        MessagePort.#pin(this);
        fireEvent(this, new Event('close'));
    }

    get [Symbol.toStringTag]() {
        return 'MessagePort';
    }

    static #detach(port) {
        port.#handle = null;
        MessagePort.#pin(port);

        if (!port.#closed) {
            setTimeout(() => port.#dispatchClose(), 0);
        }
    }

    static #receive(port) {
        const handle = port.#handle;

        if (!port.#receiving) {
            port.#receiving = true;
            MessagePort.#pin(port);
            handle.start((data, ports, kind) => {
                if (kind === DELIVER_MESSAGE_ERROR) {
                    fireEvent(port, new MessageEvent('messageerror', {}));

                    return;
                }

                fireEvent(port, new MessageEvent('message', {
                    data,
                    ports
                }));
            });
        }

        // As in Node.js, start() alone does not keep the program running.
        if (hasListeners(port, 'message')) {
            handle.ref();
        } else {
            handle.unref();
        }
    }

    static #stopReceiving(port) {
        port.#receiving = false;
        port.#handle.stop();
        MessagePort.#pin(port);
    }

    static #pin(port) {
        if (port.#handle && !port.#closed && (port.#receiving || hasListeners(port, 'close'))) {
            listeningPorts.add(port);
        } else {
            listeningPorts.delete(port);
        }
    }

    static #onListeners(port, eventName, listening) {
        if (eventName === 'close') {
            MessagePort.#pin(port);
        } else if (eventName === 'message' && port.#started && port.#handle && !port.#closed) {
            // As in Node.js, messages wait in the port once the last listener for them is
            // removed, until there is one again.
            if (listening) {
                MessagePort.#receive(port);
            } else {
                MessagePort.#stopReceiving(port);
            }
        }
    }

    // `instanceof` alone also accepts a Proxy of a port and an object that inherits from one.
    // It can run code of a Proxy, so the field, which these don't have, is checked first.
    static #isPort(t) {
        return typeof t === 'object' && t !== null && #handle in t && t instanceof MessagePort;
    }

    static #see(list, t) {
        if (list.seen.has(t)) {
            throw new DOMException('A transferable was listed more than once', 'DataCloneError');
        }

        list.seen.add(t);
    }

    static #addStream(list, stream, type) {
        MessagePort.#see(list, stream);

        const sides = getSides(stream, type);

        list.objects.push(stream);
        list.types.push(type);

        if (sides) {
            // As in Node.js, the message can also contain the sides.
            list.handles.push(null);

            for (const side of sides) {
                MessagePort.#addStream(list, side, getStreamType(side));
            }
        } else {
            const [ ours, theirs ] = core.channelNew();

            list.handles.push(theirs);
            list.streams ??= [];
            list.streams.push({ stream, type, ours, theirs });
        }
    }

    // Check a transfer list and sort it into what the native side takes. `sourcePort` (if
    // any) cannot appear in its own transfer list.
    static #sortTransfer(transfer, sourcePort) {
        const list = {
            objects: [],
            types: [],
            handles: [],
            buffers: [],
            seen: new Set(),
            // Only if there are any.
            streams: undefined,
            check: undefined
        };

        for (const t of transfer) {
            const streamType = getStreamType(t);

            if (streamType !== undefined) {
                MessagePort.#addStream(list, t, streamType);
                continue;
            }

            MessagePort.#see(list, t);

            if (MessagePort.#isPort(t)) {
                if (t === sourcePort) {
                    throw new DOMException('The source port cannot be transferred', 'DataCloneError');
                }

                const h = t.#handle;

                if (!h) {
                    throw new DOMException('A transferred port is detached', 'DataCloneError');
                }

                list.objects.push(t);
                list.types.push(TRANSFER_PORT);
                list.handles.push(h);
            } else if (core.isArrayBuffer(t)) {
                // Also covers buffers pinned by an in-flight native write. The
                // native side re-checks after serialization, since a getter can
                // start such a write while the message is being cloned.
                if (core.isImmutableArrayBuffer(t)) {
                    throw new DOMException('Cannot transfer an immutable ArrayBuffer', 'DataCloneError');
                }

                if (core.isUndetachableArrayBuffer(t)) {
                    throw new DOMException('Cannot transfer the buffer of a WebAssembly.Memory', 'DataCloneError');
                }

                list.buffers.push(t);
            } else {
                throw new DOMException('Value is not transferable', 'DataCloneError');
            }
        }

        if (list.streams) {
            // The native side calls it after serialization, since a getter can lock a stream.
            list.check = () => {
                for (const { stream, type } of list.streams) {
                    if (isLocked(stream, type)) {
                        throw new DOMException('A locked stream cannot be transferred', 'DataCloneError');
                    }
                }
            };

            list.check();
        }

        return list;
    }

    // Detach the ports that the native side has transferred, and connect the streams.
    static #finishTransfer({ objects, types, streams }) {
        for (let i = 0; i < objects.length; i++) {
            if (types[i] === TRANSFER_PORT && objects[i].#handle?.isTransferred()) {
                MessagePort.#detach(objects[i]);
            }
        }

        if (streams) {
            for (const { stream, type, ours, theirs } of streams) {
                if (theirs.isTransferred()) {
                    sendStream(stream, type, ours);
                }
            }
        }
    }

    // Post `message` on a native port handle, transferring what is in the transfer list.
    // Shared by MessagePort.postMessage and the Worker channel.
    static postMessageWithTransfer(handle, message, transferOrOptions, sourcePort) {
        const transfer = normalizeTransfer(transferOrOptions);

        // The native side must never get a list of the program, which can change while it is read.
        if (transfer === undefined || transfer === null) {
            handle.postMessage(message, noTransfer, noTransfer, noTransfer, noTransfer);

            return;
        }

        const list = MessagePort.#sortTransfer(transfer, sourcePort);

        // The native side serializes first, so a clone failure throws before
        // anything is transferred.
        handle.postMessage(message, list.objects, list.types, list.handles, list.buffers, list.check);
        MessagePort.#finishTransfer(list);
    }

    static {
        startOnce = port => {
            if (!port.#started) {
                port.start();
            }
        };

        // A port of the transfer list is not written, so it doesn't get here.
        registerCloneable(object => {
            if (#handle in object) {
                throw new TypeError('MessagePort object must be in the transfer list');
            }
        });

        cloneWithTransfer = (value, transfer) => {
            const list = MessagePort.#sortTransfer(transfer, null);

            try {
                return core.structuredCloneWithTransfer(
                    value, list.objects, list.types, list.handles, list.buffers, list.check);
            } finally {
                // Reading the copy can fail after they were transferred.
                MessagePort.#finishTransfer(list);
            }
        };
    }
}

const messagePortProto = MessagePort.prototype;

defineEventAttribute(messagePortProto, 'message');
defineEventAttribute(messagePortProto, 'messageerror');

// Per the spec, setting the `onmessage` IDL attribute for the first time implicitly starts
// the port (unlike addEventListener('message'), which does not).
const onmessageDescriptor = Object.getOwnPropertyDescriptor(messagePortProto, 'onmessage');

Object.defineProperty(messagePortProto, 'onmessage', {
    configurable: true,
    enumerable: true,
    get: onmessageDescriptor.get,
    set(listener) {
        onmessageDescriptor.set.call(this, listener);
        startOnce(this);
    }
});

function createPort(handle) {
    return new MessagePort(kCtor, handle);
}

function createTransferred(type, handleOrReadable, writable) {
    return type === TRANSFER_PORT ? createPort(handleOrReadable) : receiveStream(type, handleOrReadable, writable);
}

const postMessageWithTransfer = MessagePort.postMessageWithTransfer;

class MessageChannel {
    #port1;
    #port2;

    constructor() {
        core.markUncloneable(this);

        const [ h1, h2 ] = core.channelNew();

        this.#port1 = createPort(h1);
        this.#port2 = createPort(h2);
    }

    get port1() {
        return this.#port1;
    }

    get port2() {
        return this.#port2;
    }

    get [Symbol.toStringTag]() {
        return 'MessageChannel';
    }
}

// The native side needs what was transferred with a message before it can read the message,
// which can refer to it.
core.setCreateTransferred(createTransferred);

// Exposed on the internal core object so the worker bootstrap (a separate bundle)
// can post with transfers.
core.postMessageWithTransfer = postMessageWithTransfer;

Object.defineProperty(globalThis, 'MessagePort', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: MessagePort
});

Object.defineProperty(globalThis, 'MessageChannel', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: MessageChannel
});

export {
    MessagePort,
    MessageChannel,
    postMessageWithTransfer,
    cloneWithTransfer,
    DELIVER_MESSAGE_ERROR,
    DELIVER_ERROR
};
