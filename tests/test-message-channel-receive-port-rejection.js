import assert from 'neko:assert';

// Creating the received ports can run code of the program. It is a callback like any
// other: a promise it rejects and then handles is not an unhandled rejection, even if
// it calls something in between that runs another callback.

const outer = new MessageChannel();
const inner = new MessageChannel();
const parent = Object.getPrototypeOf(MessagePort);
const controller = new AbortController();
const handledError = new Error('handled at once');
let calls = 0;
let reported = false;

addEventListener('unhandledrejection', e => {
    // Not the other ones: a failed assertion is one as well.
    if (e.reason === handledError) {
        e.preventDefault();
        reported = true;
    }
});

const server = neko.serve({
    port: 0,
    fetch: () => new Response(new ReadableStream({
        start(c) {
            c.enqueue(new Uint8Array(10));
        }
    }))
});

const response = await fetch(`http://localhost:${server.port}/`, { signal: controller.signal });
const body = response.text().then(() => 'complete', e => e.name);

const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e);
    };
});

outer.port1.postMessage({ p: inner.port1 }, [ inner.port1 ]);

Object.setPrototypeOf(MessagePort, new Proxy(parent, {
    construct(target, args, newTarget) {
        calls++;

        const promise = Promise.reject(handledError);

        // Closes the connection, which runs a callback.
        controller.abort();
        promise.catch(() => {});

        return Reflect.construct(target, args, newTarget);
    }
}));

const { data, ports } = await received;

Object.setPrototypeOf(MessagePort, parent);

assert.eq(calls, 1, 'the constructor ran');
assert.eq(await body, 'AbortError', 'the request was aborted');
assert.ok(data.p === ports[0], 'the message arrived with its port');
assert.ok(!reported, 'the rejection was handled');

data.p.close();
inner.port2.close();
outer.port1.close();
outer.port2.close();
await server.close();
