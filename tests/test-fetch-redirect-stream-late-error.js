// A server may answer 303 before it has the whole body, and the GET that follows
// has none. The stream failing after that must not fail the GET.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

const reading = Promise.withResolvers();
const following = Promise.withResolvers();
const { signal, done } = deadline(10000);
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        if (new URL(req.url).pathname === '/target') {
            following.resolve();
            // Time for the failure to reach the client first.
            await new Promise(resolve => setTimeout(resolve, 200));

            return new Response('ok');
        }

        await reading.promise;

        return new Response(null, { status: 303, headers: { location: '/target' } });
    },
});

let first = true;
const body = new ReadableStream({
    async pull(controller) {
        if (first) {
            first = false;
            controller.enqueue(new TextEncoder().encode('first'));

            return;
        }

        reading.resolve();
        await following.promise;
        throw new Error('body broke');
    },
}, { highWaterMark: 0 });

try {
    const r = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', duplex: 'half', body, signal });

    assert.eq(await r.text(), 'ok', 'redirect followed');
} finally {
    done();
    await server.close();
}
