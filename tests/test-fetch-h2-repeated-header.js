import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, headers, literal } from './helpers/scripted-h2-server.js';

// As test-fetch-repeated-header.js, over HTTP/2.

const { signal, done } = deadline(10000);
const fields = [ literal('x-tags', 'one'), literal('x-other', 'other'), literal('x-tags', 'two') ];
const server = await createScriptedH2Server({ onRequest: ({ conn, sid }) => conn.send(headers(sid, fields, true)) });
const res = await fetch(server.url, { allowInsecure: true, signal });

assert.eq(res.headers.get('x-tags'), 'one, two');
assert.eq(res.headers.get('x-other'), 'other');

done();
server.close();
