// A connection that was busy when another request looked for one takes requests
// again once its response is complete.

import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const AT_ONCE = 5;

let connections = 0;
let arrived = 0;
let all = Promise.withResolvers();

const server = await createScriptedH1Server(async conn => {
    connections++;

    while (await conn.head() !== undefined) {
        if (++arrived % AT_ONCE === 0) {
            all.resolve();
            all = Promise.withResolvers();
        } else {
            await all.promise;
        }

        await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
    }
});

for (let round = 0; round < 3; round++) {
    const texts = await Promise.all(Array.from({ length: AT_ONCE }, async () => (await fetch(server.url)).text()));

    assert.deepEqual(texts, Array(AT_ONCE).fill('ok'));
}

assert.eq(connections, AT_ONCE);

server.close();
