import assert from 'neko:assert';

// What the listeners of a source signal do has no influence on a combined signal.

// A listener cannot keep the abort from it.
{
    const source = new AbortController();

    source.signal.addEventListener('abort', e => e.stopImmediatePropagation());

    const signal = AbortSignal.any([ source.signal ]);
    let events = 0;

    signal.addEventListener('abort', () => events++);
    source.abort('stop');
    assert.eq([ signal.aborted, signal.reason, events ], [ true, 'stop', 1 ]);
}

// It is aborted before the first listener runs, and keeps the reason of the source
// that was first.
{
    const a = new AbortController();
    const b = new AbortController();
    const seen = [];

    a.signal.onabort = () => {
        seen.push(signal.aborted, signal.reason);
        b.abort('B');
    };

    const signal = AbortSignal.any([ b.signal, a.signal ]);

    signal.onabort = () => seen.push('event');
    a.abort('A');
    assert.eq(seen, [ true, 'A', 'event' ]);
    assert.eq(signal.reason, 'A');
}

// The events come in order: the source first, then what was made from it. All of them
// have the same reason.
{
    const source = new AbortController();
    const first = AbortSignal.any([ source.signal, source.signal ]);
    const second = AbortSignal.any([ first, new AbortController().signal ]);
    const third = AbortSignal.any([ second ]);
    const order = [];

    for (const [ name, signal ] of Object.entries({ third, second, first })) {
        signal.addEventListener('abort', () => order.push(name));
    }

    source.signal.addEventListener('abort', () => order.push('source'));
    source.abort();
    assert.eq(order, [ 'source', 'first', 'second', 'third' ]);
    assert.ok([ first, second, third ].every(signal => signal.reason === source.signal.reason));
}

// Only aborting a source counts, not an event which looks like it.
{
    const source = new AbortController();
    const signal = AbortSignal.any([ source.signal ]);

    source.signal.dispatchEvent(new Event('abort'));
    assert.eq(signal.aborted, false);
}
