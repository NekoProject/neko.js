// REFUSED_STREAM says that the server did not process the request, so it is sent
// again whatever its method (RFC 9113 §8.7), but not for ever.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, REFUSED_STREAM, rstStream, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(15000);
const post = url => fetch(url, { method: 'POST', body: 'hello', allowInsecure: true, signal });

const once = await createScriptedH2Server({
    onRequest({ n, conn, sid, bodyLen }) {
        if (n === 1) {
            conn.send(rstStream(sid, REFUSED_STREAM));
        } else {
            conn.send(status(sid, 200), data(sid, String(bodyLen)));
        }
    },
});

assert.eq(await (await post(once.url)).text(), '5', 'answered the second time');
assert.eq(once.requests, 2);
once.close();

const always = await createScriptedH2Server({
    onRequest: ({ conn, sid }) => conn.send(rstStream(sid, REFUSED_STREAM)),
});
let error;

try {
    await post(always.url);
} catch (e) {
    error = e;
}

assert.ok(error instanceof TypeError, `rejected with a TypeError (${error})`);
assert.eq(always.requests, 11, 'sent 10 times more');
done();
always.close();
