import core from 'tjs:internal/core';

import { registerCloneable } from './cloneable.js';
import { defineEventAttribute, fireEvent, hasListeners, observeListeners } from './event-target';
import { weakRefTo } from './weak-objects.js';

// Guards the constructor: ports are only minted internally (MessageChannel or on
// receipt of a transferred port), never via `new MessagePort()`.
const kCtor = Symbol('kCtor');

// A port must stay alive while it can still get an event, even if user code keeps no
// reference to it: while it is started, or has a listener for 'close'.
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

function normalizeTransfer(transferOrOptions) {
    if (Array.isArray(transferOrOptions)) {
        return transferOrOptions;
    }

    if (transferOrOptions && typeof transferOrOptions === 'object') {
        return transferOrOptions.transfer ?? [];
    }

    return [];
}

class MessagePort extends EventTarget {
    // The native MessagePort handle backing this port; null once detached.
    #handle;
    #started;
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
        if (this.#started || this.#closed) {
            return;
        }

        if (!this.#handle) {
            return;
        }

        this.#started = true;
        MessagePort.#pin(this);
        this.#handle.start((data, ports, kind) => {
            if (kind === DELIVER_MESSAGE_ERROR) {
                fireEvent(this, new MessageEvent('messageerror', {}));

                return;
            }

            fireEvent(this, new MessageEvent('message', {
                data,
                ports
            }));
        });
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

    static #pin(port) {
        if (port.#handle && !port.#closed && (port.#started || hasListeners(port, 'close'))) {
            listeningPorts.add(port);
        } else {
            listeningPorts.delete(port);
        }
    }

    static #onListeners(port, eventName) {
        if (eventName === 'close') {
            MessagePort.#pin(port);
        }
    }

    // `instanceof` alone also accepts a Proxy of a port and an object that inherits from one.
    // It can run code of a Proxy, so the field, which these don't have, is checked first.
    static #isPort(t) {
        return typeof t === 'object' && t !== null && #handle in t && t instanceof MessagePort;
    }

    // Check a transfer list and sort it into what the native side takes. `sourcePort` (if
    // any) cannot appear in its own transfer list.
    static #sortTransfer(transfer, sourcePort) {
        const ports = [];
        const portHandles = [];
        const buffers = [];
        const seen = new Set();

        for (const t of transfer) {
            if (seen.has(t)) {
                throw new DOMException('A transferable was listed more than once', 'DataCloneError');
            }

            seen.add(t);

            if (MessagePort.#isPort(t)) {
                if (t === sourcePort) {
                    throw new DOMException('The source port cannot be transferred', 'DataCloneError');
                }

                const h = t.#handle;

                if (!h) {
                    throw new DOMException('A transferred port is detached', 'DataCloneError');
                }

                ports.push(t);
                portHandles.push(h);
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

                buffers.push(t);
            } else {
                throw new DOMException('Value is not transferable', 'DataCloneError');
            }
        }

        return { ports, portHandles, buffers };
    }

    // Post `message` on a native port handle, transferring the ports and ArrayBuffers
    // in the transfer list. Shared by MessagePort.postMessage and the Worker channel.
    static postMessageWithTransfer(handle, message, transferOrOptions, sourcePort) {
        const transfer = normalizeTransfer(transferOrOptions);
        const { ports, portHandles, buffers } = MessagePort.#sortTransfer(transfer, sourcePort);

        // The native side serializes first, so a clone failure throws before
        // anything is transferred. On success the transferred ports' underlying
        // handles have been neutered, so neuter the JS wrappers too.
        handle.postMessage(message, ports, portHandles, buffers);

        for (const port of ports) {
            MessagePort.#detach(port);
        }
    }

    static {
        // A port of the transfer list is not written, so it doesn't get here.
        registerCloneable(object => {
            if (#handle in object) {
                throw new TypeError('MessagePort object must be in the transfer list');
            }
        });

        cloneWithTransfer = (value, transfer) => {
            const { ports, portHandles, buffers } = MessagePort.#sortTransfer(transfer, null);

            try {
                return core.structuredCloneWithTransfer(value, ports, portHandles, buffers);
            } finally {
                // Reading the copy can fail after the ports were transferred.
                for (const port of ports) {
                    if (port.#handle?.isTransferred()) {
                        MessagePort.#detach(port);
                    }
                }
            }
        };
    }
}

const messagePortProto = MessagePort.prototype;

defineEventAttribute(messagePortProto, 'message');
defineEventAttribute(messagePortProto, 'messageerror');

// Per the spec, setting the `onmessage` IDL attribute implicitly starts the port
// (unlike addEventListener('message'), which does not).
const onmessageDescriptor = Object.getOwnPropertyDescriptor(messagePortProto, 'onmessage');

Object.defineProperty(messagePortProto, 'onmessage', {
    configurable: true,
    enumerable: true,
    get: onmessageDescriptor.get,
    set(listener) {
        onmessageDescriptor.set.call(this, listener);
        this.start();
    }
});

function createPort(handle) {
    return new MessagePort(kCtor, handle);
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

// The native side needs the ports of a message before it can read the message, which
// can refer to them.
core.setCreatePort(createPort);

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
