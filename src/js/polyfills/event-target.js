/**
 * Modified from the original:
 *
 * @author Toru Nagashima <https://github.com/mysticatea>
 * @copyright 2015 Toru Nagashima. All rights reserved.
 * See LICENSE file in root directory for full license.
 */
/**
 * @typedef {object} PrivateData
 * @property {string} eventType The event type.
 * @property {boolean} bubbles The flag to be bubbling.
 * @property {boolean} cancelable The flag to be cancelable.
 * @property {boolean} composed The flag to be composed.
 * @property {number} eventPhase The current event phase.
 * @property {EventTarget|null} currentTarget The current event target.
 * @property {boolean} canceled The flag to prevent default.
 * @property {boolean} stopped The flag to stop propagation.
 * @property {boolean} immediateStopped The flag to stop propagation immediately.
 * @property {Function|null} passiveListener The listener if the current listener is passive. Otherwise this is null.
 * @property {number} timeStamp The unix time.
 * @private
 */

/**
 * Private data for event wrappers.
 * @type {WeakMap<Event, PrivateData>}
 * @private
 */
import core from 'tjs:internal/core';

import { weakRefTo } from './weak-objects.js';

const privateData = new WeakMap();

// Captured at load time so user code overwriting Date can't break Event construction.
const dateNow = Date.now;
const { Error } = globalThis;

/**
 * Get private data.
 * @param {Event} event The event object to get private data.
 * @returns {PrivateData} The private data of the event.
 * @private
 */
function pd(event) {
    const retv = privateData.get(event);

    if (!retv) {
        throw new Error('\'this\' is expected an Event object, but got ' + event);
    }

    return retv;
}

/**
 * https://dom.spec.whatwg.org/#set-the-canceled-flag
 * @param data {PrivateData} private data.
 */
function setCancelFlag(data) {
    if (data.passiveListener !== null) {
        console.error(
            'Unable to preventDefault inside passive event listener invocation.',
            data.passiveListener);

        return;
    }

    if (!data.cancelable) {
        return;
    }

    data.canceled = true;
}


class Event {
    constructor(eventType, eventInit = null) {
        if (eventInit && typeof eventInit !== 'object') {
            throw TypeError('Value must be an object.');
        }

        privateData.set(this, {
            eventPhase: 2,
            eventType: String(eventType),
            bubbles: !!eventInit?.bubbles,
            cancelable: !!eventInit?.cancelable,
            composed: !!eventInit?.composed,
            currentTarget: null,
            canceled: false,
            stopped: false,
            immediateStopped: false,
            passiveListener: null,
            timeStamp: dateNow(),
        });

        // https://heycam.github.io/webidl/#Unforgeable
        Object.defineProperty(this, 'isTrusted', { value: false, enumerable: true });
    }

    /**
     * The type of this event.
     * @type {string}
     */
    get type() {
        return pd(this).eventType;
    }

    /**
     * The target of this event.
     * @type {EventTarget}
     */
    get target() {
        return this.currentTarget;
    }

    /**
     * The target of this event.
     * @type {EventTarget}
     */
    get currentTarget() {
        return pd(this).currentTarget;
    }

    /**
     * @returns {EventTarget[]} The composed path of this event.
     */
    composedPath() {
        const currentTarget = pd(this).currentTarget;

        if (!currentTarget) {
            return [];
        }

        return [ currentTarget ];
    }

    /**
     * Constant of NONE.
     * @type {number}
     */
    get NONE() {
        return 0;
    }

    /**
     * Constant of CAPTURING_PHASE.
     * @type {number}
     */
    get CAPTURING_PHASE() {
        return 1;
    }

    /**
     * Constant of AT_TARGET.
     * @type {number}
     */
    get AT_TARGET() {
        return 2;
    }

    /**
     * Constant of BUBBLING_PHASE.
     * @type {number}
     */
    get BUBBLING_PHASE() {
        return 3;
    }

    /**
     * The target of this event.
     * @type {number}
     */
    get eventPhase() {
        return pd(this).eventPhase;
    }

    /**
     * Stop event bubbling.
     * @returns {void}
     */
    stopPropagation() {
        pd(this).stopped = true;
    }

    /**
     * Stop event bubbling.
     * @returns {void}
     */
    stopImmediatePropagation() {
        const data = pd(this);

        data.stopped = true;
        data.immediateStopped = true;
    }

    /**
     * The flag to be bubbling.
     * @type {boolean}
     */
    get bubbles() {
        return pd(this).bubbles;
    }

    /**
     * The flag to be cancelable.
     * @type {boolean}
     */
    get cancelable() {
        return pd(this).cancelable;
    }

    /**
     * Cancel this event.
     * @returns {void}
     */
    preventDefault() {
        setCancelFlag(pd(this));
    }

    /**
     * The flag to indicate cancellation state.
     * @type {boolean}
     */
    get defaultPrevented() {
        return pd(this).canceled;
    }

    /**
     * The flag to be composed.
     * @type {boolean}
     */
    get composed() {
        return pd(this).composed;
    }

    /**
     * The unix time of this event.
     * @type {number}
     */
    get timeStamp() {
        return pd(this).timeStamp;
    }
}


/**
 * CustomEvent.
 */
class CustomEvent extends Event {
    #detail;

    constructor(eventType, eventInit = null) {
        super(eventType, eventInit);

        this.#detail = eventInit?.detail ?? null;
    }

    /**
     * Any data passed when initializing the event.
     * @type {any}
     */
    get detail() {
        return this.#detail;
    }
}


/**
 * The signal that removes a listener, and where from.
 * @typedef {object} ListenerAbort
 * @property {AbortSignal} signal
 * @property {WeakRef<EventTarget>} eventTarget
 * @property {string} eventName
 * @private
 */

/**
 * @typedef {object} ListenerNode
 * @property {number} id Grows with every listener added, on any target.
 * @property {Function|null} listener Null once the listener was removed. A dispatch may still hold the node then.
 * @property {number} flags CAPTURE, ATTRIBUTE, PASSIVE, ONCE and INDEXED. One number, as every property makes
 * adding a listener slower.
 * @property {ListenerAbort|null} abort Set if it was added with a signal.
 * @property {ListenerNode|null} next
 * @private
 */

/**
 * The first listener of each event a target has listeners for.
 * @typedef {Map<string, ListenerNode>} Listeners
 * @private
 */

/**
 * @type {WeakMap<object, Listeners>}
 * @private
 */
const listenersMap = new WeakMap();

// Listener flags. The first two tell listeners with the same function apart.
const CAPTURE = 1;
const ATTRIBUTE = 2;
const PASSIVE = 4;
const ONCE = 8;
const KIND = CAPTURE | ATTRIBUTE;

// All listeners of an event have this flag if there is a ListenerIndex for them, or none.
const INDEXED = 16;

/**
 * Check whether a given value is an object or not.
 * @param {any} x The value to check.
 * @returns {boolean} `true` if the value is an object.
 */
function isObject(x) {
    return x !== null && typeof x === 'object';
}

/**
 * Get listeners.
 * @param {EventTarget} eventTarget The event target to get.
 * @returns {Listeners} The listeners.
 * @private
 */
function getListeners(eventTarget) {
    const listeners = listenersMap.get(eventTarget);

    if (!listeners) {
        throw new TypeError(
            '\'this\' is expected an EventTarget object, but got another value.'
        );
    }

    return listeners;
}

// The observer of a target, on its Listeners. Hardly any target has one, and this way
// the others do without a property for it.
const kObserver = Symbol('observer');

/**
 * @callback ListenersObserver
 * @param {EventTarget} eventTarget The event target.
 * @param {string} eventName The event name.
 * @param {boolean} hasListeners Whether there are listeners for it now.
 * @returns {void}
 */

/**
 * Get told when a target gets its first listener for an event, and when it has lost
 * the last one.
 * @param {EventTarget} eventTarget The event target, which has no listeners yet.
 * @param {ListenersObserver} observer The function to call.
 * @returns {void}
 */
function observeListeners(eventTarget, observer) {
    getListeners(eventTarget)[kObserver] = observer;
}

/**
 * @param {EventTarget} eventTarget The event target.
 * @param {string} eventName The event name.
 * @returns {boolean} Whether there are listeners for the event.
 */
function hasListeners(eventTarget, eventName) {
    return getListeners(eventTarget).has(eventName);
}

/**
 * What the `signal` option needs to know about AbortSignal. That extends EventTarget,
 * so this module cannot import it.
 * @type {{is:Function,addListener:Function,deleteListener:Function}}
 * @private
 */
let abortSignals;

/**
 * @param {object} accessors
 * @param {(value: any) => boolean} accessors.is Whether a value is an AbortSignal.
 * @param {(signal: AbortSignal, node: ListenerNode) => void} accessors.addListener
 * Have removeAbortedListener() called for the node when the signal aborts. This must
 * not keep the node alive.
 * @param {(signal: AbortSignal, node: ListenerNode) => void} accessors.deleteListener Undo that.
 * @returns {void}
 */
function setAbortSignals(accessors) {
    abortSignals = accessors;
}

// With more listeners for an event than this, an index costs less than searching the list.
const MAX_UNINDEXED = 32;

// The indexes of a target by event name, on its Listeners. Like an observer, hardly
// any target has one.
const kIndexes = Symbol('indexes');

/**
 * Finds the listeners of one event without searching the list, which would take a time
 * in proportion to the square of their number to add or remove them all.
 * @private
 */
class ListenerIndex {
    /**
     * The last node of the list.
     * @type {ListenerNode|null}
     */
    last = null;

    // The node before that of each listener, or null for the first one. A function can be
    // there twice, so the second Map has the listeners that capture. The one of the event
    // attribute is in neither: whoever needs that searches the list.
    #previous = [ new Map(), new Map() ];

    /**
     * @param {Function} listener
     * @param {number} kind CAPTURE or 0.
     * @returns {ListenerNode|null|undefined} The node before that of the listener, null if it
     * is the first one, or undefined if there is no such listener.
     */
    findPrevious(listener, kind) {
        return this.#previous[kind].get(listener);
    }

    append(node) {
        node.flags |= INDEXED;
        this.#setPrevious(node, this.last);
        this.last = node;
    }

    /**
     * @param {ListenerNode} node The node, which is still in the list.
     * @param {ListenerNode|null} prev The node before it, or null if it is the first one.
     * @returns {void}
     */
    remove(node, prev) {
        if (!(node.flags & ATTRIBUTE)) {
            this.#previous[node.flags & CAPTURE].delete(node.listener);
        }

        if (node.next !== null) {
            this.#setPrevious(node.next, prev);
        } else {
            this.last = prev;
        }
    }

    #setPrevious(node, prev) {
        if (!(node.flags & ATTRIBUTE)) {
            this.#previous[node.flags & CAPTURE].set(node.listener, prev);
        }
    }
}

/**
 * @param {Listeners} listeners The listeners of the target.
 * @param {string} eventName The event name, which has listeners.
 * @returns {void}
 * @private
 */
function createIndex(listeners, eventName) {
    const index = new ListenerIndex();

    for (let node = listeners.get(eventName); node !== null; node = node.next) {
        index.append(node);
    }

    listeners[kIndexes] ??= new Map();
    listeners[kIndexes].set(eventName, index);
}

let lastNodeId = 0;

/**
 * Add a listener at the end of its list.
 * @param {EventTarget} eventTarget The event target.
 * @param {Listeners} listeners The listeners of the target.
 * @param {string} eventName The event name.
 * @param {ListenerNode|null} last The last node of the list, or null if it is empty.
 * @param {ListenerNode} node The node of the listener.
 * @returns {void}
 * @private
 */
function appendNode(eventTarget, listeners, eventName, last, node) {
    if (last !== null) {
        last.next = node;

        if (last.flags & INDEXED) {
            listeners[kIndexes].get(eventName).append(node);
        }
    } else {
        listeners.set(eventName, node);
        listeners[kObserver]?.(eventTarget, eventName, true);
    }
}

/**
 * Find the node before a given one.
 * @param {Listeners} listeners The listeners of the target.
 * @param {string} eventName The event name.
 * @param {ListenerNode} node The node, which must be in the list, and not that of the event attribute.
 * @param {ListenerNode|null} hint A node to search from. It was before the given one, but may have been removed.
 * @returns {ListenerNode|null} The node before it, or null if it is the first one.
 * @private
 */
function findPrevious(listeners, eventName, node, hint) {
    if (node.flags & INDEXED) {
        return listeners[kIndexes].get(eventName).findPrevious(node.listener, node.flags & CAPTURE);
    }

    let prev = hint !== null && hint.listener !== null ? hint : null;
    let current = prev !== null ? prev.next : listeners.get(eventName);

    while (current !== node) {
        prev = current;
        current = current.next;
    }

    return prev;
}

/**
 * Take a node out of its list. It keeps its own `next`, so that a dispatch which
 * is at this node finds the way on.
 * @param {EventTarget} eventTarget The event target.
 * @param {Listeners} listeners The listeners of the target.
 * @param {string} eventName The event name.
 * @param {ListenerNode|null} prev The node before it, or null if it is the first one.
 * @param {ListenerNode} node The node.
 * @returns {void}
 * @private
 */
function removeNode(eventTarget, listeners, eventName, prev, node) {
    if (node.flags & INDEXED) {
        listeners[kIndexes].get(eventName).remove(node, prev);
    }

    if (prev !== null) {
        prev.next = node.next;
    } else if (node.next !== null) {
        listeners.set(eventName, node.next);
    } else {
        listeners.delete(eventName);
        listeners[kIndexes]?.delete(eventName);
        listeners[kObserver]?.(eventTarget, eventName, false);
    }

    node.listener = null;

    if (node.abort !== null) {
        abortSignals.deleteListener(node.abort.signal, node);
        node.abort = null;
    }
}

/**
 * Remove a listener whose signal has aborted.
 * @param {ListenerNode} node The node of the listener.
 * @returns {void}
 */
function removeAbortedListener(node) {
    const { eventTarget, eventName } = node.abort;
    const target = eventTarget.deref();

    // It is gone if only another listener of the signal, removed just now, referred to it.
    if (target) {
        const listeners = getListeners(target);

        removeNode(target, listeners, eventName, findPrevious(listeners, eventName, node, null), node);
    }
}

/**
 * Get the property descriptor for the event attribute of a given event.
 * @param {string} eventName The event name to get property descriptor.
 * @returns {PropertyDescriptor} The property descriptor.
 * @private
 */
function defineEventAttributeDescriptor(eventName) {
    return {
        get() {
            const listeners = getListeners(this);
            let node = listeners.get(eventName);

            while (node) {
                if (node.flags & ATTRIBUTE) {
                    return node.listener;
                }

                node = node.next;
            }

            return null;
        },

        set(listener) {
            if (typeof listener !== 'function' && !isObject(listener)) {
                listener = null;
            }

            const listeners = getListeners(this);

            let prev = null;
            let node = listeners.get(eventName);

            while (node && !(node.flags & ATTRIBUTE)) {
                prev = node;
                node = node.next;
            }

            if (node) {
                if (listener !== null) {
                    // A new handler takes the place of the old one, also in a
                    // dispatch which has not come to it yet.
                    node.listener = listener;
                } else {
                    removeNode(this, listeners, eventName, prev, node);
                }
            } else if (listener !== null) {
                appendNode(this, listeners, eventName, prev, {
                    id: ++lastNodeId,
                    listener,
                    flags: ATTRIBUTE,
                    abort: null,
                    next: null,
                });
            }
        },
        configurable: true,
        enumerable: true,
    };
}

/**
 * Define an event attribute (e.g. `eventTarget.onclick`).
 * @param {Object} eventTargetPrototype The event target prototype to define an event attrbite.
 * @param {string} eventName The event name to define.
 * @returns {void}
 */
function defineEventAttribute(eventTargetPrototype, eventName) {
    Object.defineProperty(
        eventTargetPrototype,
        `on${eventName}`,
        defineEventAttributeDescriptor(eventName)
    );
}

class ErrorEvent extends Event {
    #message;
    #filename;
    #lineno;
    #colno;
    #error;

    constructor(type, init = {}) {
        super(type, init);
        core.markUncloneable(this);

        this.#message = init.message ?? '';
        this.#filename = init.filename ?? '';
        this.#lineno = init.lineno ?? 0;
        this.#colno = init.colno ?? 0;
        this.#error = init.error;
    }

    get message() {
        return this.#message;
    }

    get filename() {
        return this.#filename;
    }

    get lineno() {
        return this.#lineno;
    }

    get colno() {
        return this.#colno;
    }

    get error() {
        return this.#error;
    }
}

// Guards against infinite recursion when an 'error' handler itself throws.
let reportingException = false;

function messageOf(error) {
    try {
        return String(error instanceof Error ? error.message : error);
    } catch {
        // Such as an object without a prototype.
        return '';
    }
}

/**
 * Fire a cancelable 'error' event at the global scope for an exception that nothing caught.
 * The runtime calls it as well, for those of timers, microtasks and other callbacks.
 * @param {any} error The exception.
 * @param {boolean} [checkpoints] See dispatch().
 * @returns {boolean} Whether a listener canceled the event, so the program goes on.
 */
function dispatchError(error, checkpoints = true) {
    if (reportingException) {
        return false;
    }

    reportingException = true;

    try {
        return !dispatch(globalThis, new ErrorEvent('error', {
            message: messageOf(error),
            error,
            cancelable: true,
        }), checkpoints);
    } catch {
        // Such as when the program has broken a global that events need. Reporting must never throw.
        return false;
    } finally {
        reportingException = false;
    }
}

/**
 * Report an exception that must not reach the caller of the code that threw it, such
 * as one of an event listener, per the DOM/HTML "report the exception" algorithm: fire
 * a cancelable 'error' ErrorEvent at the global scope. If no handler cancels it, it is
 * an uncaught exception. As in Node.js, that ends the program or the worker, but only
 * once the JS that is running now is done.
 * @param {any} error The exception.
 * @param {boolean} [checkpoints] See dispatch().
 * @returns {void}
 */
function reportException(error, checkpoints) {
    if (!dispatchError(error, checkpoints)) {
        core.reportUncaught(error);
    }
}

/**
 * Call the listeners for an event.
 * @param {EventTarget} eventTarget The event target.
 * @param {Event} event The event to dispatch.
 * @param {boolean} checkpoints Whether to run the pending microtasks after each listener, as
 * browsers do unless other JS waits for the listeners.
 * @returns {boolean} `false` if canceled.
 * @private
 */
function dispatch(eventTarget, event, checkpoints) {
    if (typeof event !== 'object') {
        throw new TypeError('Argument 1 of EventTarget.dispatchEvent is not an object.');
    }

    if (!(event instanceof Event)) {
        throw new TypeError('Argument 1 of EventTarget.dispatchEvent does not implement interface Event.');
    }

    const data = pd(event);

    // Set the current target.
    data.currentTarget = eventTarget;

    const listeners = getListeners(eventTarget);
    const eventName = event.type;
    let node = listeners.get(eventName);

    // Listeners added from here on wait for the next dispatch. Their nodes come
    // last in the list and have a higher id.
    const lastId = lastNodeId;

    // This doesn't process capturing phase and bubbling phase.
    // This isn't participating in a tree.
    let prev = null;

    while (node && node.id <= lastId) {
        const listener = node.listener;

        // Skip a listener which an earlier one removed.
        if (listener === null) {
            node = node.next;
            continue;
        }

        // Remove this listener if it's once
        if (node.flags & ONCE) {
            removeNode(eventTarget, listeners, eventName, findPrevious(listeners, eventName, node, prev), node);
        } else {
            prev = node;
        }

        // Call this listener
        data.passiveListener = node.flags & PASSIVE ? listener : null;

        try {
            if (typeof listener === 'function') {
                listener.call(eventTarget, event);
            } else if (!(node.flags & ATTRIBUTE) && typeof listener.handleEvent === 'function') {
                listener.handleEvent(event);
            }
        } catch (err) {
            // Per DOM, a throwing listener must not propagate out of dispatchEvent
            // nor stop the remaining listeners: report it and continue.
            reportException(err, checkpoints);
        }

        if (checkpoints) {
            const reporting = reportingException;

            // They are not part of the 'error' handler, so what they throw gets an event, too.
            reportingException = false;
            core.drainMicrotasks();
            reportingException = reporting;
        }

        // Break if `event.stopImmediatePropagation` was called.
        if (data.immediateStopped) {
            break;
        }

        node = node.next;
    }

    data.passiveListener = null;
    data.eventPhase = 0;
    // data.currentTarget = null; ?

    return !data.canceled;
}

/**
 * EventTarget.
 */
class EventTarget {
    constructor() {
        this.__init();
    }

    __init() {
        listenersMap.set(this, new Map());
    }

    /**
     * Add a given listener to this event target.
     * @param {string} eventName The event name to add.
     * @param {Function} listener The listener to add.
     * @param {boolean|{capture?:boolean,passive?:boolean,once?:boolean,signal?:AbortSignal}} [options]
     * The options for this listener.
     * @returns {void}
     */
    addEventListener(eventName, listener, options) {
        const optionsIsObj = isObject(options);
        const signal = optionsIsObj ? options.signal : undefined;

        if (signal !== undefined && !abortSignals.is(signal)) {
            throw new TypeError('The \'signal\' option should be an AbortSignal.');
        }

        if (!listener) {
            return;
        }

        if (typeof listener !== 'function' && !isObject(listener)) {
            throw new TypeError('\'listener\' should be a function or an object.');
        }

        if (signal !== undefined && signal.aborted) {
            return;
        }

        const self = this ?? globalThis;
        const listeners = getListeners(self);
        const kind = (optionsIsObj ? options.capture : options) ? CAPTURE : 0;
        const newNode = {
            id: ++lastNodeId,
            listener,
            flags: optionsIsObj ? kind | (options.passive ? PASSIVE : 0) | (options.once ? ONCE : 0) : kind,
            abort: null,
            next: null,
        };

        let node = listeners.get(eventName);
        let last = null;

        if (node && node.flags & INDEXED) {
            const index = listeners[kIndexes].get(eventName);

            if (index.findPrevious(listener, kind) !== undefined) {
                return;
            }

            last = index.last;
        } else {
            let count = 0;

            // Traverse to the tail while checking duplication..
            while (node) {
                if (
                    node.listener === listener &&
                    (node.flags & KIND) === kind
                ) {
                    // Should ignore duplication.
                    return;
                }

                last = node;
                node = node.next;
                count++;
            }

            if (count >= MAX_UNINDEXED) {
                createIndex(listeners, eventName);
            }
        }

        // Add it.
        appendNode(self, listeners, eventName, last, newNode);

        if (signal !== undefined) {
            // The target keeps the signal, but not the other way round, so a long-lived
            // signal does not collect the targets it was used with.
            newNode.abort = { signal, eventTarget: weakRefTo(self), eventName };
            abortSignals.addListener(signal, newNode);
        }
    }

    /**
     * Remove a given listener from this event target.
     * @param {string} eventName The event name to remove.
     * @param {Function} listener The listener to remove.
     * @param {boolean|{capture?:boolean,passive?:boolean,once?:boolean}} [options] The options for this listener.
     * @returns {void}
     */
    removeEventListener(eventName, listener, options) {
        if (!listener) {
            return;
        }

        const self = this ?? globalThis;
        const listeners = getListeners(self);
        const kind = (isObject(options) ? options.capture : options) ? CAPTURE : 0;

        let prev = null;
        let node = listeners.get(eventName);

        if (node && node.flags & INDEXED) {
            prev = listeners[kIndexes].get(eventName).findPrevious(listener, kind);

            if (prev !== undefined) {
                removeNode(self, listeners, eventName, prev, prev !== null ? prev.next : node);
            }

            return;
        }

        while (node) {
            if (
                node.listener === listener &&
                (node.flags & KIND) === kind
            ) {
                removeNode(self, listeners, eventName, prev, node);

                return;
            }

            prev = node;
            node = node.next;
        }
    }

    /**
     * Dispatch a given event.
     * @param {Event|{type:string}} event The event to dispatch.
     * @returns {boolean} `false` if canceled.
     */
    dispatchEvent(event) {
        return dispatch(this ?? globalThis, event, false);
    }
}


const { dispatchEvent } = EventTarget.prototype;

/**
 * Dispatch an event of the runtime's own, from a native callback or a microtask. Not for one
 * that is sent while the program waits for a call to return, like that of controller.abort():
 * microtasks must not run before then, so that takes dispatchEvent().
 * @param {EventTarget} eventTarget The event target.
 * @param {Event} event The event to dispatch.
 * @returns {boolean} `false` if canceled.
 */
function fireEvent(eventTarget, event) {
    // As in Node.js, the program can put its own function in place of dispatchEvent().
    if (eventTarget.dispatchEvent !== dispatchEvent) {
        return eventTarget.dispatchEvent(event);
    }

    return dispatch(eventTarget, event, true);
}

/**
 * Like fireEvent(), but for the global scope, and whatever the program has done to that.
 * @param {Event} event The event to dispatch.
 * @returns {boolean} `false` if canceled.
 */
function fireGlobalEvent(event) {
    return dispatch(globalThis, event, true);
}

export {
    defineEventAttribute,
    dispatchError,
    fireEvent,
    fireGlobalEvent,
    hasListeners,
    observeListeners,
    removeAbortedListener,
    reportException,
    setAbortSignals,
    EventTarget,
    Event,
    CustomEvent,
    ErrorEvent
};
