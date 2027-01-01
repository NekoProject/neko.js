// An XMLHttpRequest waits for its answer on an HTTP/3 connection, while others on it time out
// before the server has acknowledged them. The server is to hear of that at once, and answers two of
// them only then. Prints what the server gets and the events.

import { serveH3ThroughRelay } from './h3-through-relay.js';

const waitingSeen = Promise.withResolvers();
const lateSeen = Promise.withResolvers();
const timedOut = Promise.withResolvers();
const answered = Promise.withResolvers();
const cancelled = Promise.withResolvers();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const requests = [];

const h3 = await serveH3ThroughRelay(async req => {
    const { pathname } = new URL(req.url);

    requests.push(`${req.method} ${pathname}`);

    if (pathname === '/waiting') {
        waitingSeen.resolve();
        await answered.promise;
    } else if (pathname === '/endless') {
        return new Response(new ReadableStream({
            async pull(controller) {
                await sleep(20);
                controller.enqueue(new Uint8Array(1));
            },
            cancel: () => cancelled.resolve('yes'),
        }));
    } else if (pathname === '/late') {
        if (requests.filter(r => r.endsWith('/late')).length === 2) {
            lateSeen.resolve();
        }

        await timedOut.promise;

        return req.method === 'GET' ?
            new Response('late') :
            new Response(null, { status: 307, headers: { Location: '/followed' } });
    }

    return new Response(pathname);
});

function send(method, path, timeout = 0) {
    const xhr = new XMLHttpRequest();
    const events = [];
    const ended = new Promise(resolve => {
        xhr.onloadend = resolve;
    });

    xhr.open(method, h3.base + path);
    xhr.timeout = timeout;
    xhr.onload = xhr.onerror = xhr.ontimeout = e => events.push(e.type);
    xhr.send(method === 'POST' ? 'body' : null);

    return { ended, result: () => `${method} ${path}: ${events.join(' ')} ${xhr.responseText}`.trim() };
}

const first = send('GET', '/first');

await first.ended;

const waiting = send('GET', '/waiting');

await waitingSeen.promise;
// The server's acknowledgments do not arrive from here on.
h3.relay.holdToClient = true;

const late = [ send('GET', '/endless', 200), send('GET', '/late', 200), send('POST', '/late', 200) ];

await lateSeen.promise;
await Promise.all(late.map(r => r.ended));

const heard = await Promise.race([ cancelled.promise, sleep(3000).then(() => 'no') ]);

h3.relay.holdToClient = false;
timedOut.resolve();
// Time for the late answers to arrive, and for the redirect to be followed.
await sleep(200);
answered.resolve();
await waiting.ended;

const next = send('GET', '/next');

await next.ended;
console.log(`server: ${requests.join(', ')}`);
console.log(`endless answer cancelled: ${heard}`);
console.log([ first, waiting, ...late, next ].map(r => r.result()).join('\n'));
console.log(`connections: ${h3.relay.ports.length}`);
await h3.close();
