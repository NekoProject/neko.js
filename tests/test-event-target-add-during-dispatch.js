import assert from 'neko:assert';

// A listener added while an event is dispatched is called from the next event on.
const calls = [];
const count = (target, listener) => {
    const before = calls.length;

    target.dispatchEvent(new Event('x'));

    return calls.slice(before).filter(l => l === listener).length;
};

{
    const target = new EventTarget();
    const added = () => calls.push(added);

    target.addEventListener('x', () => target.addEventListener('x', added));
    assert.eq(count(target, added), 0, 'not called by the event it was added in');
    assert.eq(count(target, added), 1, 'called by the next one');
}

// Removing a listener and adding it again makes it a new one.
{
    const target = new EventTarget();
    const moved = () => calls.push(moved);

    target.addEventListener('x', () => {
        target.removeEventListener('x', moved);
        target.addEventListener('x', moved);
    });
    target.addEventListener('x', moved);
    assert.eq(count(target, moved), 0, 'not called by the event it was added again in');
}

// The same for a handler attribute.
{
    const { signal } = new AbortController();
    const log = [];

    signal.addEventListener('abort', () => {
        signal.onabort = () => log.push('handler');
    }, { once: true });
    signal.dispatchEvent(new Event('abort'));
    assert.eq(log, [], 'a handler set during the event is not called by it');
    signal.dispatchEvent(new Event('abort'));
    assert.eq(log, [ 'handler' ], 'the handler is called by the next event');
}
