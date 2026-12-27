import assert from 'neko:assert';

// A long-lived signal does not keep the targets which it was a signal option for, nor
// what their listeners refer to.
const COUNT = 50;
const long = new AbortController();

// In a function of its own, so that no variable holds the last target.
function make(getSignal) {
    const refs = [];

    for (let i = 0; i < COUNT; i++) {
        const target = new EventTarget();

        target.addEventListener('x', () => target, { signal: getSignal() });
        refs.push(new WeakRef(target));
    }

    return refs;
}

for (const getSignal of [
    () => long.signal,
    () => AbortSignal.any([ long.signal, new AbortController().signal ]),
]) {
    const refs = make(getSignal);

    neko.engine.gc.run();
    assert.eq(refs.filter(ref => ref.deref()).length, 0, String(getSignal));
}

// Aborting frees the listeners. The first one here is all that refers to the second
// target, whose listener is to be removed next.
const first = new EventTarget();

(() => {
    const second = new EventTarget();

    first.addEventListener('x', () => second, { signal: long.signal });
    second.addEventListener('x', () => {}, { signal: long.signal });
})();

long.abort();
first.dispatchEvent(new Event('x'));
