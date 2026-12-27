// The answer to a request that was aborted goes to nobody, but what it adds to
// HPACK's dynamic table counts (RFC 9113 §4.3): later answers on the connection
// may refer to it, to a custom header with a long name as well.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { headers, indexed, literal, createScriptedH2Server } from './helpers/scripted-h2-server.js';

const name = `x-${'long-'.repeat(20)}name`;
const { signal, done } = deadline(10000);
const ac = new AbortController();
const aborted = Promise.withResolvers();

const server = await createScriptedH2Server({
    async onRequest({ n, conn, sid }) {
        if (n === 1) {
            ac.abort();
            await aborted.promise;
            conn.send(headers(sid, [ literal(name, 'value') ], true));
        } else {
            conn.send(headers(sid, [ indexed(62) ], true));
        }
    },
});

const error = await fetch(server.url, { allowInsecure: true, signal: ac.signal }).catch(e => e);

assert.eq(error.name, 'AbortError');
aborted.resolve();

const res = await fetch(server.url, { allowInsecure: true, signal });

assert.eq(res.headers.get(name), 'value');
assert.eq(server.connections, 1, 'both on one connection');

done();
server.close();
