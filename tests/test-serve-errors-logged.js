import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// Why a client got a 500, or half a body, is printed. The client only learns that it did.

const { signal, done } = deadline(5000);
const logged = [];

console.error = error => logged.push(error.message);

const handlers = {
    '/sync': () => {
        throw new Error('sync');
    },
    '/async': async () => {
        throw new Error('async');
    },
    '/nothing': () => {},
    '/header': () => new Response('', { headers: { 'x-invalid': '\x01' } }),
    '/body': () => new Response(new ReadableStream({
        start: controller => controller.error(new Error('body')),
    })),
    '/chunk': () => new Response(new ReadableStream({
        start: controller => controller.enqueue('text'),
    })),
};
const messages = {
    '/sync': 'sync',
    '/async': 'async',
    '/nothing': 'The fetch handler did not return a Response',
    '/header': 'invalid response header: x-invalid',
    '/body': 'body',
    '/chunk': 'a response body can only have chunks of bytes, such as a Uint8Array',
};

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => handlers[new URL(req.url).pathname](),
});

for (const [ path, message ] of Object.entries(messages)) {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { signal });
    const failed = await response.text().then(() => false, () => true);

    assert.eq([ response.status, failed ], path === '/body' || path === '/chunk' ? [ 200, true ] : [ 500, false ], path);
    assert.eq(logged.splice(0), [ message ], path);
}

done();
