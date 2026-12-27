// A server that is about to close an HTTP/2 connection says so with GOAWAY and
// goes on to answer the requests it took (RFC 9113 §6.8). They must not fail,
// nor be sent again: the server carries them out. Further requests go to
// another connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, goaway, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
const post = url => fetch(url, { method: 'POST', body: 'hello', allowInsecure: true, signal });

const taken = Promise.withResolvers();
const second = Promise.withResolvers();
const server = await createScriptedH2Server({
    async onRequest({ n, conn, sid, bodyLen }) {
        if (n === 1) {
            await conn.send(goaway(sid));
            taken.resolve();
            // Answered only once the second request is done, so that one cannot
            // have waited for this connection to go.
            await second.promise;
        }

        conn.send(status(sid, 200), data(sid, `${n}: ${bodyLen}`));
    },
});

const first = post(server.url);

await taken.promise;
// Let the client read the GOAWAY first.
await new Promise(r => setTimeout(r, 200));

assert.eq(await (await post(server.url)).text(), '2: 5', 'a request made after the GOAWAY is answered');
assert.eq(server.connections, 2, 'on a connection of its own');
second.resolve();

assert.eq(await (await first).text(), '1: 5', 'the request the server took is answered');
assert.eq(server.requests, 2, 'neither was sent twice');

done();
server.close();
