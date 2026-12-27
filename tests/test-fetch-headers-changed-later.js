import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A request is what the caller said when calling fetch(). What they do to the
// options after that is for the next request.

let head;
const server = await createScriptedH1Server(async conn => {
    while ((head = await conn.head()) !== undefined) {
        await conn.body(Number(/^content-length: (\d+)$/im.exec(head)?.[1] ?? 0));
        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${head.length}\r\n\r\n${head}`);
    }
});

const kinds = {
    'an object': [ { 'x-mode': 'first' }, headers => {
        headers['x-mode'] = 'late';
        headers['x-new'] = '1';
    } ],
    'an array': [ [ [ 'x-mode', 'first' ] ], headers => {
        headers[0][1] = 'late';
        headers.push([ 'x-new', '1' ]);
    } ],
    'Headers': [ new Headers({ 'x-mode': 'first' }), headers => {
        headers.set('x-mode', 'late');
        headers.set('x-new', '1');
    } ],
};

try {
    for (const [ kind, [ headers, change ] ] of Object.entries(kinds)) {
        // with a body, more time passes until the request goes out
        for (const init of [ {}, { method: 'POST', body: 'data' } ]) {
            const sent = structuredClone([ ...new Headers(headers) ]);
            const response = fetch(server.url, { ...init, headers });

            change(headers);

            const lines = (await (await response).text()).split('\r\n');

            assert.deepEqual(lines.filter(line => line.startsWith('x-')), sent.map(([ name, value ]) => `${name}: ${value}`),
                `${kind}, ${init.method ?? 'GET'}`);
        }
    }

    const request = new Request(server.url, { headers: { 'x-mode': 'first' } });
    const response = fetch(request);

    request.headers.set('x-mode', 'late');
    assert.ok((await (await response).text()).includes('x-mode: first'), 'the headers of a Request');

    let reads = 0;

    await (await fetch(server.url, {
        headers: {
            get 'x-counted'() {
                return String(++reads);
            },
        },
    })).text();
    assert.eq(reads, 1, 'a getter is called once');
} finally {
    server.close();
}

// Whether to check the certificate must not change either.
const tls = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key }, fetch: () => new Response('ok') });

try {
    for (const allowInsecure of [ true, false ]) {
        const init = { allowInsecure, headers: { connection: 'close' } };
        const response = fetch(`https://127.0.0.1:${tls.port}/`, init);

        init.allowInsecure = !allowInsecure;
        assert.eq(await response.then(r => r.text(), () => 'refused'), allowInsecure ? 'ok' : 'refused');
    }
} finally {
    await tls.close();
}
