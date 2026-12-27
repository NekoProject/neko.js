// A GOAWAY with an error does not say which requests were processed: one of them
// may be what the server did not like. They fail, and are not sent again.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, ENHANCE_YOUR_CALM, goaway } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
const server = await createScriptedH2Server({
    onRequest: ({ conn }) => conn.send(goaway(0, ENHANCE_YOUR_CALM)),
});

let error;

try {
    await fetch(server.url, { allowInsecure: true, signal });
} catch (e) {
    error = e;
}

assert.ok(error instanceof TypeError, `rejected with a TypeError (${error})`);
assert.ok(error.message.includes(`GOAWAY, error ${ENHANCE_YOUR_CALM}`), `the message says why (${error.message})`);
assert.eq(server.requests, 1, 'sent once');

done();
server.close();
