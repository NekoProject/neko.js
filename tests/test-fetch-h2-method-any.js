import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

// Over HTTP/2 any method that is a token arrives as it was given too, both when
// the request opens the connection and when it joins one.

// lws writes each field as a literal, its name too, and :method first.
function methodOf(block) {
    const text = new TextDecoder().decode(block);

    assert.ok(text.startsWith('\0\x07:method'), `:method comes first (${JSON.stringify(text)})`);

    return text.slice(10, 10 + block[9]);
}

const server = await createScriptedH2Server({
    onRequest({ conn, sid, block, bodyLen }) {
        conn.send(status(sid, 200), data(sid, `${methodOf(block)}, ${bodyLen}`));
    },
});
const { signal, done } = deadline(15000);

async function send(method, body) {
    const res = await fetch(server.url, { method, body, signal, allowInsecure: true });

    return res.text();
}

const methods = [ 'PROPFIND', 'patch', 'RAW', 'MQTT', 'QUIC', 'UDP' ];

try {
    assert.eq(
        await Promise.all(methods.map(method => send(method, 'data'))),
        methods.map(method => `${method}, 4`),
        'at the same time, with a body',
    );

    for (const method of methods) {
        assert.eq(await send(method), `${method}, 0`, `${method}: no body`);
    }

    assert.eq(server.connections, 1, 'on one connection');
} finally {
    done();
    server.close();
}
