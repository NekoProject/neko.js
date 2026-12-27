import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// A handler that has read enough of a body can cancel it, and still answer. What the client goes on
// to send is dropped.

const events = [];
const enough = {
    'body.cancel()': req => req.body.cancel(),
    'break': async req => {
        for await (const chunk of req.body) {
            events.push(new TextDecoder().decode(chunk));
            break;
        }
    },
};

for (const [ name, stop ] of Object.entries(enough)) {
    const rest = Promise.withResolvers();

    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        async fetch(req) {
            if (req.method === 'GET') {
                return new Response('next');
            }

            await stop(req);
            events.push('canceled');
            await rest.promise;

            return new Response('enough', { status: 413 });
        },
    });
    const connection = await neko.connect('tcp', '127.0.0.1', server.port);
    const { readable, writable } = await connection.opened;
    const writer = writable.getWriter();
    const send = text => writer.write(new TextEncoder().encode(text));

    events.length = 0;
    await send('POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n3\r\none\r\n');

    while (!events.includes('canceled')) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }

    await send('3\r\ntwo\r\n');

    // Another client, so that the server has read 'two' before the handler answers.
    assert.ok((await rawHttp1(server.port, 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).endsWith('next'),
        `${name}: the server goes on`);
    await send('0\r\n\r\nGET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    rest.resolve();

    let answers = '';

    for await (const chunk of readable) {
        answers += new TextDecoder().decode(chunk);
    }

    connection.close();
    assert.deepEqual(events, name === 'break' ? [ 'one', 'canceled' ] : [ 'canceled' ], `${name}: what the handler got`);
    assert.ok(/^HTTP\/1.1 413 .*\r\n\r\nenough.*HTTP\/1.1 200 .*\r\n\r\nnext$/s.test(answers), `${name}: ${answers}`);
}
