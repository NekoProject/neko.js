import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A redirect fails the handshake: following it would hand the caller's headers to whoever the server
// points at.

const followed = [];
const target = await createScriptedH1Server(async conn => {
    followed.push(await conn.head());
    conn.close();
});
const server = await createScriptedH1Server(async conn => {
    const head = await conn.head();
    const [ , to, status ] = /^GET \/(\w+)\/(\d+) /.exec(head) ?? [];

    if (!status) {
        followed.push(head);
        conn.close();

        return;
    }

    const location = to === 'same' ? '/followed' : `${target.url}followed`;

    await conn.write(`HTTP/1.1 ${status} Moved\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`);
});

function connect(path) {
    const { promise, resolve } = Promise.withResolvers();
    const events = [];
    const ws = new WebSocket(server.url.replace('http', 'ws') + path, { headers: { authorization: 'secret' } });

    ws.onopen = () => events.push('open');
    ws.onerror = () => events.push('error');
    ws.onclose = event => resolve([ ...events, event.code, event.wasClean ]);

    return promise;
}

try {
    const paths = [ 'other', 'same' ].flatMap(to => [ 301, 302, 303, 307, 308 ].map(status => `${to}/${status}`));
    const results = await Promise.all(paths.map(connect));

    results.forEach((result, i) => assert.eq(result, [ 'error', 1006, false ], paths[i]));
    assert.eq(followed, [], 'no request to where the redirects point');
} finally {
    server.close();
    target.close();
}
