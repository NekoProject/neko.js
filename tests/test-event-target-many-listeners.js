import assert from 'neko:assert';

// With many listeners for an event, an index finds them. Everything has to be as with a few.
const COUNT = 100;

// An AbortSignal, as that has an event attribute.
function make() {
    const target = new AbortController().signal;
    const log = [];
    const listeners = Array.from({ length: COUNT }, (_, i) => () => log.push(i));

    for (const listener of listeners) {
        target.addEventListener('abort', listener);
    }

    return {
        target,
        listeners,
        called(eventName = 'abort') {
            log.length = 0;
            target.dispatchEvent(new Event(eventName));

            return log.join();
        },
    };
}

const all = Array.from({ length: COUNT }, (_, i) => i);
const without = (...gone) => all.filter(i => !gone.includes(i));

{
    const { target, listeners, called } = make();

    for (const listener of listeners) {
        target.addEventListener('abort', listener);
    }

    assert.eq(called(), all.join(), 'each listener is added once');
}

{
    const { target, listeners, called } = make();
    const removed = [ 0, 1, 50, 51, 52, 98, 99 ];

    for (const i of removed) {
        target.removeEventListener('abort', listeners[i]);
        target.removeEventListener('abort', listeners[i]);
    }

    assert.eq(called(), without(...removed).join(), 'the others stay');

    for (const i of removed) {
        target.addEventListener('abort', listeners[i]);
    }

    assert.eq(called(), [ ...without(...removed), ...removed ].join(), 'added again, they come last');
}

{
    const { target, listeners, called } = make();

    target.addEventListener('abort', listeners[7], true);
    assert.eq(called(), [ ...all, 7 ].join(), 'capturing or not is a difference');
    target.removeEventListener('abort', listeners[7]);
    assert.eq(called(), [ ...without(7), 7 ].join());
    target.removeEventListener('abort', listeners[7], true);
    assert.eq(called(), without(7).join());
    target.addEventListener('abort', listeners[7], true);
    assert.eq(called(), [ ...without(7), 7 ].join(), 'a capturing one can be added again');
}

{
    const { target, listeners, called } = make();

    for (const listener of listeners) {
        target.addEventListener('other', listener);
    }

    for (const i of [ 50, 99 ]) {
        target.removeEventListener('other', listeners[i]);
    }

    target.addEventListener('other', listeners[50]);
    target.removeEventListener('abort', listeners[20]);
    assert.eq(called(), without(20).join(), 'each event has its own listeners');
    assert.eq(called('other'), [ ...without(50, 99), 50 ].join());
}

{
    const { target, listeners, called } = make();

    target.onabort = listeners[7];
    assert.eq(called(), [ ...all, 7 ].join(), 'onabort is a listener of its own');
    target.removeEventListener('abort', listeners[7]);
    target.addEventListener('abort', listeners[7]);
    assert.eq(called(), [ ...without(7), 7, 7 ].join());
    target.onabort = listeners[8];
    assert.eq(target.onabort, listeners[8]);
    assert.eq(called(), [ ...without(7), 8, 7 ].join(), 'a new handler takes the place of the old one');
    target.removeEventListener('abort', listeners[99]);
    target.onabort = null;
    assert.eq(target.onabort, null);
    target.removeEventListener('abort', listeners[7]);
    target.removeEventListener('abort', listeners[8]);
    assert.eq(called(), without(7, 8, 99).join(), 'listeners[8] was found without the handler');
}

{
    const { target, listeners, called } = make();
    const controller = new AbortController();

    for (const i of [ 0, 40, 41, 99 ]) {
        target.removeEventListener('abort', listeners[i]);
        target.addEventListener('abort', listeners[i], { signal: controller.signal });
    }

    controller.abort();
    assert.eq(called(), without(0, 40, 41, 99).join(), 'a signal removes its listeners');
}

{
    const { target, listeners, called } = make();

    for (const i of [ 3, 4, 99 ]) {
        target.removeEventListener('abort', listeners[i]);
        target.addEventListener('abort', listeners[i], { once: true });
    }

    target.addEventListener('abort', () => {
        target.removeEventListener('abort', listeners[10]);
        target.removeEventListener('abort', listeners[11]);
    }, { once: true });
    assert.eq(called(), [ ...without(3, 4, 99), 3, 4, 99 ].join());
    assert.eq(called(), without(3, 4, 10, 11, 99).join(), 'what ran once is gone');
}

{
    const { target, listeners, called } = make();

    for (const listener of listeners) {
        target.removeEventListener('abort', listener);
    }

    assert.eq(called(), '', 'none is left');

    for (const listener of listeners.toReversed()) {
        target.addEventListener('abort', listener);
    }

    assert.eq(called(), all.toReversed().join(), 'an empty list can be filled again');
}
