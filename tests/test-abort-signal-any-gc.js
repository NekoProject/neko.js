import assert from 'neko:assert';

// A long-lived signal does not keep the signals that AbortSignal.any() made from it.
const COUNT = 50;
const long = new AbortController();

function alive(refs) {
    neko.engine.gc.run();

    return refs.filter(ref => ref.deref()).length;
}

// In a function of its own, so that no variable holds the last signal.
function make(use) {
    const refs = [];

    for (let i = 0; i < COUNT; i++) {
        const request = new AbortController();
        const signal = AbortSignal.any([ long.signal, request.signal ]);

        use(signal, request);
        refs.push(new WeakRef(signal));
    }

    return refs;
}

const noop = () => {};

assert.eq(alive(make(noop)), 0, 'unused signals');

assert.eq(alive(make(signal => {
    signal.addEventListener('abort', noop);
    signal.addEventListener('other', noop);
    signal.removeEventListener('abort', noop);
    signal.onabort = noop;
    signal.onabort = null;
})), 0, 'signals whose listeners were removed');

assert.eq(alive(make((signal, request) => {
    signal.addEventListener('abort', () => signal.reason);
    request.abort();
})), 0, 'signals which the other source aborted');

assert.eq(alive(make(signal => AbortSignal.any([ signal ]).throwIfAborted())), 0, 'signals others were made from');
