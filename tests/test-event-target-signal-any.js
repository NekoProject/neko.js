import assert from 'neko:assert';

// A combined signal as the signal option of addEventListener().
const fire = target => target.dispatchEvent(new Event('x'));

// Nothing but the listener refers to the signal.
for (const which of [ 0, 1 ]) {
    const sources = [ new AbortController(), new AbortController() ];
    const target = new EventTarget();
    let calls = 0;

    target.addEventListener('x', () => calls++, { signal: AbortSignal.any(sources.map(s => s.signal)) });
    neko.engine.gc.run();
    fire(target);
    assert.eq(calls, 1, 'before');
    sources[which].abort();
    fire(target);
    assert.eq(calls, 1, `after source ${which} aborted`);
}

// It listens to the combined signal, and one of its sources removes it.
{
    const source = new AbortController();
    const signal = AbortSignal.any([ source.signal ]);

    signal.addEventListener('abort', () => assert.fail('removed before'), { signal: source.signal });
    source.abort();
    assert.eq(signal.aborted, true);
}
