// Fixture for test-fetch-large-cookies.js, in a process with a cookie jar of its own.
//
// Prints the cookies that a request has over each protocol, without the padding of
// their values.
import { serveH3ThroughRelay } from './h3-through-relay.js';
import { bytes } from './quic-crypto.js';
import { createScriptedH1Server } from './scripted-h1-server.js';
import { createScriptedH2Server, data, status } from './scripted-h2-server.js';

const find = text => [ ...text.matchAll(/(c\d+=\d+)-v{990,}/g) ].map(m => m[1]);
const result = {};

const h1 = await createScriptedH1Server(async conn => {
    result['HTTP/1.1'] = find(await conn.head() ?? '');
    await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok');
    conn.close();
});
const h2 = await createScriptedH2Server({
    onRequest(req) {
        result['HTTP/2'] = find(new TextDecoder().decode(req.block));
        req.conn.send(status(req.sid, 200), data(req.sid, 'ok'));
    },
});
const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
    closeFirst(id, write, block) {
        result['HTTP/3'] = find(new TextDecoder().decode(block));
        write([ 3, bytes(0x00, 0x04, 0 /* no settings */) ], [ id, bytes(1, 3, 0, 0, 0xd9 /* :status 200 */), true ]);
    },
});

for (const { url } of [ h1, h2 ]) {
    await (await fetch(url, { credentials: 'include', allowInsecure: true })).text();
}

await h3.fetch('/', { credentials: 'include' });

console.log(JSON.stringify(result));
neko.exit(0);
