import assert from 'neko:assert';

// As in Node.js, no microtask runs before a call that dispatches an event returns: not between
// the listeners, and not for the 'error' event of one that throws.
const url = 'http://127.0.0.1:1/';
const log = [];

function listen(target, type) {
    for (const n of [ 1, 2 ]) {
        target.addEventListener(type, event => {
            event.preventDefault();
            log.push(`listener ${n}`);
            queueMicrotask(() => log.push(`microtask ${n}`));
        }, { once: true });
    }
}

const calls = {
    'dispatchEvent()'() {
        const target = new EventTarget();

        listen(target, 'x');

        return () => target.dispatchEvent(new Event('x'));
    },
    'dispatchEvent() with a listener that throws'() {
        const target = new EventTarget();

        target.addEventListener('x', () => {
            throw new Error('from the listener');
        });
        listen(globalThis, 'error');

        return () => target.dispatchEvent(new Event('x'));
    },
    'AbortController.abort()'() {
        const controller = new AbortController();

        listen(controller.signal, 'abort');

        return () => controller.abort();
    },
    'AbortController.abort() for AbortSignal.any()'() {
        const controller = new AbortController();
        const signal = AbortSignal.any([ controller.signal ]);

        listen(signal, 'abort');

        return () => controller.abort();
    },
    'XMLHttpRequest.open()'() {
        const xhr = new XMLHttpRequest();

        listen(xhr, 'readystatechange');

        return () => xhr.open('GET', url);
    },
    'XMLHttpRequest.send()'() {
        const xhr = new XMLHttpRequest();

        xhr.open('GET', url);
        listen(xhr, 'loadstart');

        return () => xhr.send();
    },
    'FileReader.abort()'() {
        const reader = new FileReader();

        reader.readAsText(new Blob([ 'x' ]));
        listen(reader, 'abort');

        return () => reader.abort();
    },
};

const expected = [ 'listener 1', 'listener 2', 'returned', 'microtask 1', 'microtask 2' ];

// The caller is a microtask here, and a timer below.
for (const [ name, prepare ] of Object.entries(calls)) {
    const call = prepare();

    await null;
    call();
    log.push('returned');
    await null;
    assert.eq(log.splice(0), expected, name);
}

for (const [ name, prepare ] of Object.entries(calls)) {
    await new Promise(resolve => setTimeout(() => {
        prepare()();
        log.push('returned');
        queueMicrotask(resolve);
    }));
    assert.eq(log.splice(0), expected, `${name} in a timer`);
}
