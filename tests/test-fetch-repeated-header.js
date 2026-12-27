import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The value of each line counts. lws keeps the headers it has no token for, as these, apart.

const { signal, done } = deadline(10000);
const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nX-Tags: one\r\nX-Other: other\r\nx-tags: two\r\n\r\n');
});
const { headers } = await fetch(server.url, { signal });

assert.eq(headers.get('x-tags'), 'one, two');
assert.eq(headers.get('x-other'), 'other');

done();
server.close();
