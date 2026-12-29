import core from 'tjs:internal/core';

import {
    defineEventAttribute,
    fireEvent,
    observeListeners,
    removeAbortedListener,
    setAbortSignals,
    EventTarget,
    Event
} from './event-target.js';
import { WeakObjects } from './weak-objects.js';

const MAX_TIMEOUT = 2 ** 32 - 1;

function defaultAbortReason() {
    return new DOMException('This operation was aborted', 'AbortError');
}

// Module-private accessors, captured from inside the class so they can reach the
// private members without exposing them.
let signalAbort;
let isAbortSignal;
let abortListenersChanged;

class AbortSignal extends EventTarget {
    #aborted = false;
    #reason;

    // A signal made by any() depends on its sources, which are never such signals
    // themselves. Neither side keeps the other alive, so combining a long-lived signal
    // with short-lived ones leaves nothing behind. As the only exception, sources keep
    // the dependent signals that have a listener for their abort event: nothing else
    // may refer to those.
    #sources = null;
    #dependents = null;
    #listenedDependents = null;

    // The listeners that were added with this signal as an option, on any target. The
    // targets keep them.
    #listeners = null;

    get aborted() {
        return this.#aborted;
    }

    get reason() {
        return this.#reason;
    }

    throwIfAborted() {
        if (this.#aborted) {
            throw this.#reason;
        }
    }

    // https://dom.spec.whatwg.org/#abortsignal-signal-abort
    #signalAbort(reason, dispatch) {
        if (this.#aborted) {
            return;
        }

        if (reason === undefined) {
            reason = defaultAbortReason();
        }

        const dependents = this.#dependents?.alive();

        // Every signal is aborted before the first listener runs, which may look at the
        // others or abort another source.
        this.#setAborted(reason);

        if (dependents) {
            for (const signal of dependents) {
                signal.#setAborted(reason);
            }
        }

        this.#runAbortSteps(dispatch);

        if (dependents) {
            for (const signal of dependents) {
                signal.#runAbortSteps(dispatch);
            }
        }
    }

    #setAborted(reason) {
        this.#aborted = true;
        this.#reason = reason;
        this.#dependents = null;
        this.#listenedDependents = null;

        if (this.#sources !== null) {
            for (const source of this.#sources.alive()) {
                source.#dependents?.delete(this);
                source.#listenedDependents?.delete(this);
            }

            this.#sources = null;
        }
    }

    #runAbortSteps(dispatch) {
        if (this.#listeners !== null) {
            const listeners = this.#listeners.alive();

            this.#listeners = null;
            listeners.forEach(removeAbortedListener);
        }

        dispatch(this, new Event('abort'));
    }

    #dependOn(source) {
        this.#sources.add(source);
        source.#dependents ??= new WeakObjects();
        source.#dependents.add(this);
    }

    static {
        signalAbort = (signal, reason, dispatch) => signal.#signalAbort(reason, dispatch);
        isAbortSignal = value => value !== null && typeof value === 'object' && #aborted in value;
        setAbortSignals({
            is: isAbortSignal,
            addListener: (signal, node) => {
                signal.#listeners ??= new WeakObjects();
                signal.#listeners.add(node);
            },
            deleteListener: (signal, node) => signal.#listeners?.delete(node),
        });

        abortListenersChanged = (signal, eventName, hasListeners) => {
            if (eventName !== 'abort') {
                return;
            }

            for (const source of signal.#sources?.alive() ?? []) {
                if (hasListeners) {
                    source.#listenedDependents ??= new Set();
                    source.#listenedDependents.add(signal);
                } else {
                    source.#listenedDependents?.delete(signal);
                }
            }
        };
    }

    static abort(reason) {
        const signal = new AbortSignal();

        signal.#setAborted(reason !== undefined ? reason : defaultAbortReason());

        return signal;
    }

    // Checks the delay as Node does. The standard converts it to a number first, and then
    // allows fractions and up to 2 ** 53 - 1.
    static timeout(ms) {
        if (typeof ms !== 'number') {
            throw new TypeError('AbortSignal.timeout() takes a number of milliseconds.');
        }

        if (!Number.isInteger(ms) || ms < 0 || ms > MAX_TIMEOUT) {
            throw new RangeError(`AbortSignal.timeout() takes an integer from 0 to ${MAX_TIMEOUT}, not ${ms}.`);
        }

        const signal = new AbortSignal();

        const timer = core.setTimeout(() => {
            signal.#signalAbort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
                fireEvent);
        }, ms);

        core.unrefTimer(timer);

        return signal;
    }

    static any(iterable) {
        // An iterator can only be read once, and an array may change later.
        const signals = [ ...iterable ];

        for (const s of signals) {
            if (!isAbortSignal(s)) {
                throw new TypeError('AbortSignal.any() takes AbortSignal objects only.');
            }
        }

        const signal = new AbortSignal();
        const aborted = signals.find(s => s.#aborted);

        if (aborted) {
            signal.#setAborted(aborted.#reason);

            return signal;
        }

        signal.#sources = new WeakObjects();

        for (const s of signals) {
            for (const source of s.#sources?.alive() ?? [ s ]) {
                signal.#dependOn(source);
            }
        }

        observeListeners(signal, abortListenersChanged);

        return signal;
    }
}

defineEventAttribute(AbortSignal.prototype, 'abort');

AbortSignal.prototype[Symbol.toStringTag] = 'AbortSignal';

class AbortController {
    constructor() {
        this.signal = new AbortSignal();
    }

    abort(reason) {
        // Not with fireEvent(), which would run microtasks before this returns.
        signalAbort(this.signal, reason, (signal, event) => signal.dispatchEvent(event));
    }
}

AbortController.prototype[Symbol.toStringTag] = 'AbortController';

Object.defineProperties(globalThis, {
    AbortController: {
        enumerable: true,
        configurable: true,
        writable: true,
        value: AbortController
    },
    AbortSignal: {
        enumerable: true,
        configurable: true,
        writable: true,
        value: AbortSignal
    }
});
