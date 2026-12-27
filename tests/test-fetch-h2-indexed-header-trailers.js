// fetch has no use for trailers, but what they add to HPACK's dynamic table
// counts: later answers on the connection may refer to it, to a custom header
// with a long name as well.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { data, headers, indexed, literal, status, createScriptedH2Server } from './helpers/scripted-h2-server.js';

const name = `x-${'long-'.repeat(20)}name`;
const { signal, done } = deadline(10000);

const server = await createScriptedH2Server({
    onRequest: ({ n, conn, sid }) => n === 1 ?
        conn.send(status(sid, 200), data(sid, 'ok', false), headers(sid, [ literal(name, 'value') ], true, null)) :
        conn.send(headers(sid, [ indexed(62) ], true)),
});

const first = await fetch(server.url, { allowInsecure: true, signal });

assert.eq(await first.text(), 'ok');
assert.eq(first.headers.get(name), null, 'a trailer is not a header');

const second = await fetch(server.url, { allowInsecure: true, signal });

assert.eq(second.headers.get(name), 'value');
assert.eq(server.connections, 1, 'both on one connection');

done();
server.close();
