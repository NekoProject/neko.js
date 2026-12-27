import assert from 'neko:assert';

// Nothing but its sources may know a combined signal that somebody listens to. The
// listener is still called.
const ways = {
    addEventListener: (signal, listener) => signal.addEventListener('abort', listener),
    once: (signal, listener) => signal.addEventListener('abort', listener, { once: true }),
    onabort: (signal, listener) => {
        signal.onabort = listener;
    },
    'one of two listeners left': (signal, listener) => {
        const other = () => {};

        signal.addEventListener('abort', other);
        signal.addEventListener('abort', listener);
        signal.removeEventListener('abort', other);
    },
    'made from a combined signal': (signal, listener) => {
        AbortSignal.any([ signal ]).addEventListener('abort', listener);
    },
};

for (const [ name, listen ] of Object.entries(ways)) {
    for (const which of [ 0, 1 ]) {
        const sources = [ new AbortController(), new AbortController() ];
        const reasons = [];

        listen(AbortSignal.any(sources.map(source => source.signal)), e => reasons.push(e.target.reason));
        neko.engine.gc.run();
        sources[which].abort(which);
        assert.eq(reasons, [ which ], `${name}, source ${which}`);
    }
}

// Also if the source is a timeout signal which only the combined signal was made from.
// The timer keeps the test running, which the timeout signal does not.
const timer = setTimeout(() => assert.fail('the listener was not called'), 10_000);
const reason = await new Promise(resolve => {
    AbortSignal.any([ AbortSignal.timeout(20), new AbortController().signal ])
        .addEventListener('abort', e => resolve(e.target.reason));
    neko.engine.gc.run();
});

clearTimeout(timer);
assert.eq(reason.name, 'TimeoutError');
