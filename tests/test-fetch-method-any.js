import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// fetch sends any method that is a token, spelled as the caller did, except for
// the six the standard uppercases. libwebsockets has a meaning of its own for
// the last four here.
// https://fetch.spec.whatwg.org/#concept-method-normalize

const methods = {
    PROPFIND: 'PROPFIND',
    propfind: 'propfind',
    patch: 'patch',
    pUt: 'PUT',
    '!#$%&\'*+-.^_`|~09azAZ': '!#$%&\'*+-.^_`|~09azAZ',
    RAW: 'RAW',
    MQTT: 'MQTT',
    QUIC: 'QUIC',
    UDP: 'UDP',
};

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const body = await conn.body(Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0));

        const answer = `${head.split('\r\n')[0]}, ${body}`;

        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${answer.length}\r\n\r\n${answer}`);
    }
});
const { signal, done } = deadline(15000);

try {
    for (const [ method, sent ] of Object.entries(methods)) {
        assert.eq(new Request(server.url, { method }).method, sent, `${method}: Request.method`);

        const plain = await fetch(server.url, { method, signal });

        assert.eq(await plain.text(), `${sent} / HTTP/1.1, 0`, `${method}: no body`);

        const withBody = await fetch(server.url, { method, body: 'data', signal });

        assert.eq(await withBody.text(), `${sent} / HTTP/1.1, 4`, `${method}: body`);
    }
} finally {
    done();
    server.close();
}
