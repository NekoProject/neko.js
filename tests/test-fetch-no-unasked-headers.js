// An Origin header is for a browser to send: a server takes a request with one
// for a cross-origin request and may refuse it. Pragma and Cache-Control make
// every cache on the way ask the server again. fetch sends none of them unless
// told to.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const heads = [];
const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head())) {
        heads.push(head.toLowerCase());
        await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n');
    }
});

const { signal, done } = deadline(10000);

await (await fetch(server.url, { signal })).text();
await (await fetch(server.url, { signal, headers: { Origin: 'https://example.com', 'Cache-Control': 'max-age=0' } })).text();

for (const name of [ 'origin', 'pragma', 'cache-control' ]) {
    assert.ok(!heads[0].includes(`\r\n${name}:`), `${name} is not sent unasked:\n${heads[0]}`);
}

assert.ok(heads[1].includes('\r\norigin: https://example.com'), 'an Origin of the program is sent');
assert.ok(heads[1].includes('\r\ncache-control: max-age=0'), 'a Cache-Control of the program is sent');

done();
server.close();
