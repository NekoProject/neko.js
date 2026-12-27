// A Content-Length set by the caller went out next to the client's own, and
// neko.serve answers two with 400.
import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const heads = [];
const server = await createScriptedH1Server(async conn => {
    heads.push(await conn.head());
    await conn.body(4);
    await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
});

try {
    for (const name of [ 'content-length', 'Content-Length' ]) {
        await (await fetch(server.url, {
            method: 'POST',
            body: 'data',
            headers: { [name]: '4' },
            signal: AbortSignal.timeout(5000),
        })).text();

        const lengths = heads.pop().split('\r\n').filter(line => /^content-length:/i.test(line));

        assert.eq(lengths.join().toLowerCase(), 'content-length: 4', name);
    }
} finally {
    server.close();
}
