import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// The microtasks of a listener run before the next listener, as in browsers, if no code of the
// program waits for the event to be dispatched. Node.js calls all listeners first.
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(request, { server }) {
        if (request.url.endsWith('/missing')) {
            return new Response(null, { status: 404 });
        }

        return server.upgrade(request) ? undefined : new Response('data: x\n\n', {
            headers: { 'content-type': 'text/event-stream' },
        });
    },
    websocket: { open: ws => ws.sendText('x') },
});
const host = `127.0.0.1:${server.port}`;
const worker = code => new Worker(URL.createObjectURL(new Blob([ code ])));

function request(url = `http://${host}/`) {
    const xhr = new XMLHttpRequest();

    xhr.open('GET', url);
    xhr.send();

    return xhr;
}

const events = {
    'AbortSignal.timeout() abort': () => AbortSignal.timeout(1),
    'BroadcastChannel message': type => {
        const channel = new BroadcastChannel(type);

        new BroadcastChannel(type).postMessage(1);

        return channel;
    },
    'EventSource open': () => new EventSource(`http://${host}/`),
    'EventSource message': () => new EventSource(`http://${host}/`),
    'EventSource error': () => new EventSource(`http://${host}/missing`),
    'FileReader load': () => {
        const reader = new FileReader();

        reader.readAsText(new Blob([ 'x' ]));

        return reader;
    },
    'MessagePort message': () => {
        const { port1, port2 } = new MessageChannel();

        port1.postMessage(1);
        port2.start();

        return port2;
    },
    'MessagePort close': () => {
        const { port1, port2 } = new MessageChannel();

        port1.close();

        return port2;
    },
    'WebSocket open': () => new WebSocket(`ws://${host}/`),
    'WebSocket message': () => new WebSocket(`ws://${host}/`),
    'WebSocket close': () => {
        const ws = new WebSocket(`ws://${host}/`);

        ws.onopen = () => ws.close();

        return ws;
    },
    'WebSocket error': () => new WebSocket(`ws://${host}/missing`),
    'Worker message': () => worker('postMessage(1)'),
    'Worker error': () => worker('throw new Error("from the worker")'),
    'XMLHttpRequest readystatechange': () => request(),
    'XMLHttpRequest progress': () => request(),
    'XMLHttpRequest load': () => request(),
    'XMLHttpRequest loadend': () => request(),
    'XMLHttpRequest error': () => request('unknown://example.com/'),
};

const keepAlive = setInterval(() => {}, 1000);

for (const [ name, create ] of Object.entries(events)) {
    // Microtasks don't run between listeners while others wait for those of an earlier event.
    await new Promise(resolve => setTimeout(resolve));

    const type = name.split(' ').at(-1);
    const target = create(type);
    const log = [];

    await new Promise(resolve => {
        target.addEventListener(type, () => {
            log.push('listener 1');
            queueMicrotask(() => log.push('microtask'));
        }, { once: true });
        target.addEventListener(type, () => {
            log.push('listener 2');
            resolve();
        }, { once: true });
    });
    assert.eq(log, [ 'listener 1', 'microtask', 'listener 2' ], name);
    target.close?.();
    target.terminate?.();
}

// The same in the Worker.
const echo = worker(`
    const log = [];

    addEventListener('message', () => {
        log.push('listener 1');
        queueMicrotask(() => log.push('microtask'));
    });
    addEventListener('message', () => {
        log.push('listener 2');
        postMessage(log);
    });
`);
const reply = new Promise(resolve => {
    echo.onmessage = event => resolve(event.data);
});

echo.postMessage(1);
assert.eq(await reply, [ 'listener 1', 'microtask', 'listener 2' ], 'message in a Worker');
echo.terminate();
clearInterval(keepAlive);
await server.close();

// The events of the global scope, in the order that they come.
const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'microtasks-between-global-listeners.js')
]);

assert.eq(stderr, '');
assert.eq(stdout.split('\n'), [ 'load', 'unhandledrejection', 'error', 'beforeunload' ].flatMap(type =>
    [ `${type} 1`, 'microtask', `${type} 2` ]));
assert.eq(status.exit_status, 0);
