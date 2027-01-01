import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';

// As in Node.js, no microtask runs before a call returns, although these natives call a
// handler during the call: the one that aborts a request, and those that close a listener.
const data = new TextEncoder().encode('data: x\n\n');
let arrived;

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(request) {
        arrived.resolve();

        if (/\/(first|last)$/.test(request.url)) {
            return new Response();
        }

        return request.url.endsWith('/stream')
            ? new Response(new ReadableStream({ start: controller => controller.enqueue(data) }), {
                headers: { 'content-type': 'text/event-stream' },
            })
            : new Promise(() => {});
    },
});
const url = `http://127.0.0.1:${server.port}`;
const { signal, done } = deadline(20000);
const failed = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

// Each resolves with the call to check.
const calls = {
    async 'AbortController.abort() before the response'() {
        const controller = new AbortController();

        fetch(url, { signal: controller.signal }).catch(() => {});
        await arrived.promise;

        return () => controller.abort();
    },
    async 'AbortController.abort() during the response'() {
        const controller = new AbortController();
        const { body } = await fetch(`${url}/stream`, { signal: controller.signal });
        const reader = body.getReader();

        await reader.read();
        reader.closed.catch(() => {});

        return () => controller.abort();
    },
    async 'AbortController.abort() during the upload'() {
        const controller = new AbortController();

        fetch(url, {
            method: 'POST',
            duplex: 'half',
            body: new ReadableStream({ start: controller => controller.enqueue(data) }),
            signal: controller.signal,
        }).catch(() => {});
        await arrived.promise;

        return () => controller.abort();
    },
    async 'ReadableStreamDefaultReader.cancel()'() {
        const reader = (await fetch(`${url}/stream`)).body.getReader();

        await reader.read();

        return () => reader.cancel();
    },
    async 'XMLHttpRequest.abort()'() {
        const xhr = new XMLHttpRequest();

        xhr.open('GET', url);
        xhr.send();
        await arrived.promise;

        return () => xhr.abort();
    },
    async 'EventSource.close()'() {
        const source = new EventSource(`${url}/stream`);

        await new Promise(resolve => {
            source.onmessage = resolve;
        });

        return () => source.close();
    },
    async 'TCPServerSocket.close()'() {
        const listener = await neko.listen('tcp', '127.0.0.1', 0);
        const { readable } = await listener.opened;

        readable.getReader();

        return () => listener.close();
    },
    async 'TLSServerSocket.close()'() {
        const listener = await neko.listen('tls', '127.0.0.1', 0, { cert, key });

        await listener.opened;

        return () => listener.close();
    },
};

async function check(name, prepare, run) {
    arrived = Promise.withResolvers();

    const call = await Promise.race([ prepare(), failed ]);
    const log = [];

    await run(() => {
        queueMicrotask(() => log.push('microtask'));
        call();
        log.push('returned');
    });
    assert.eq(log, [ 'returned', 'microtask' ], name);
}

try {
    // The caller is a microtask, and a timer.
    for (const [ name, prepare ] of Object.entries(calls)) {
        await check(name, prepare, async call => {
            await null;
            call();
            await null;
        });
        await check(`${name} in a timer`, prepare, call => new Promise(resolve => setTimeout(() => {
            call();
            queueMicrotask(resolve);
        })));
    }

    // Microtasks that each end a request run one after the other. When they were nested, about
    // a hundred of them overflowed the stack.
    const ends = [];

    for (let i = 0; i < 5; i++) {
        arrived = Promise.withResolvers();
        ends.push(await Promise.race([ calls['AbortController.abort() before the response'](), failed ]));
    }

    let running = 0;

    for (const end of ends) {
        queueMicrotask(() => {
            assert.eq(++running, 1, 'one at a time');
            end();
            running--;
        });
    }

    await null;
    assert.eq(running, 0);

    // An object that is used again right after abort() belongs to whoever did so last.
    arrived = Promise.withResolvers();

    const xhr = new XMLHttpRequest();
    const loaded = new Promise(resolve => {
        xhr.onload = resolve;
    });

    xhr.open('GET', url);
    xhr.send();
    await Promise.race([ arrived.promise, failed ]);

    for (const name of [ 'first', 'last' ]) {
        queueMicrotask(() => {
            xhr.abort();
            xhr.open('GET', `${url}/${name}`);
            xhr.send();
        });
    }

    await Promise.race([ loaded, failed ]);
    assert.eq(xhr.responseURL, `${url}/last`);
} finally {
    done();
    await server.close();
}
