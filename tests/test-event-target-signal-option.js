import assert from 'neko:assert';

// The signal option of addEventListener().
const fire = target => target.dispatchEvent(new Event('x'));

// Aborting removes the listeners there are and keeps new ones out.
{
    const target = new EventTarget();
    const other = new EventTarget();
    const controller = new AbortController();
    const { signal } = controller;
    const log = [];

    target.addEventListener('x', () => log.push('plain'), { signal });
    target.addEventListener('x', () => log.push('capture'), { signal, capture: true });
    target.addEventListener('x', { handleEvent: () => log.push('object') }, { signal });
    target.addEventListener('x', () => log.push('without'));
    other.addEventListener('x', () => log.push('other'), { signal });
    fire(target);
    fire(other);
    assert.eq(log.splice(0), [ 'plain', 'capture', 'object', 'without', 'other' ], 'before');

    controller.abort();
    target.addEventListener('x', () => log.push('late'), { signal });
    fire(target);
    fire(other);
    assert.eq(log, [ 'without' ], 'after');
}

// A listener that aborts the signal: the event does not reach the ones it removes.
{
    const target = new EventTarget();
    const controller = new AbortController();
    const log = [];

    target.addEventListener('x', () => {
        log.push('aborts');
        controller.abort();
    });
    target.addEventListener('x', () => log.push('removed'), { signal: controller.signal });
    target.addEventListener('x', () => log.push('last'));
    fire(target);
    assert.eq(log, [ 'aborts', 'last' ]);
}

// They are removed before the abort event, which nothing can keep from happening.
{
    const target = new EventTarget();
    const controller = new AbortController();
    let calls = 0;

    controller.signal.addEventListener('abort', e => {
        e.stopImmediatePropagation();
        fire(target);
    });
    target.addEventListener('x', () => calls++, { signal: controller.signal });
    controller.abort();
    assert.eq(calls, 0);
}

// The signal is done with a listener that was removed in another way.
{
    const target = new EventTarget();
    const controller = new AbortController();
    const { signal } = controller;
    let calls = 0;
    const listener = () => calls++;

    target.addEventListener('x', listener, { signal });
    target.removeEventListener('x', listener);
    target.addEventListener('x', listener);

    const once = new EventTarget();

    once.addEventListener('x', listener, { signal, once: true });
    fire(once);
    once.addEventListener('x', listener);
    calls = 0;

    controller.abort();
    fire(target);
    fire(once);
    assert.eq(calls, 2, 'the same function, added again without the signal, stays');
}

// Adding a listener twice has no effect, so neither has the signal.
{
    const target = new EventTarget();
    const controller = new AbortController();
    let calls = 0;
    const listener = () => calls++;

    target.addEventListener('x', listener);
    target.addEventListener('x', listener, { signal: controller.signal });
    controller.abort();
    fire(target);
    assert.eq(calls, 1);
}

// Listeners of the signal itself, and of the global object.
{
    const controller = new AbortController();
    const { signal } = controller;
    let calls = 0;

    signal.addEventListener('abort', () => calls++, { signal });
    addEventListener('x', () => calls++, { signal });
    controller.abort();
    fire(globalThis);
    assert.eq(calls, 0);
}

// Anything else than a signal is refused, undefined stands for none.
{
    const target = new EventTarget();

    for (const signal of [ null, {}, 1, 'text', new EventTarget(), { aborted: false } ]) {
        assert.throws(() => target.addEventListener('x', () => assert.fail('added'), { signal }), TypeError);
        assert.throws(() => target.addEventListener('x', null, { signal }), TypeError);
    }

    fire(target);

    let calls = 0;

    target.addEventListener('x', () => calls++, { signal: undefined });
    fire(target);
    assert.eq(calls, 1);
}
