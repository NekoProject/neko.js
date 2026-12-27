// The Host header is the URL's. One set by the caller is ignored, as in Node: it
// went out as a second one, which an h2 server resets the stream for.
import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const init = { headers: { Host: 'own.example' }, allowInsecure: true, signal: AbortSignal.timeout(10_000) };

{
    let head;
    const server = await createScriptedH1Server(async conn => {
        head = await conn.head();
        await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    });

    await (await fetch(server.url, init)).text();
    server.close();

    const hosts = head.split('\r\n').filter(line => /^host:/i.test(line)).map(line => line.toLowerCase());

    assert.eq(hosts.join(), `host: ${new URL(server.url).host}`, 'h1');
}

{
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key, alpn: [ 'h2' ] },
        fetch: (req, info) => new Response(`${info.httpVersion} ${req.headers.get('host')} ${new URL(req.url).host}`),
    });
    const host = `127.0.0.1:${server.port}`;

    try {
        const text = await (await fetch(`https://${host}/`, init)).text();

        assert.eq(text, `2 ${host} ${host}`, 'h2');
    } finally {
        await server.close();
    }
}
