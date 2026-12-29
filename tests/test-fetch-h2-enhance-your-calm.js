// ENHANCE_YOUR_CALM does not say whether the server processed the request (RFC 9113 §7),
// so only one that is safe to replay is sent again. Node's server resets requests with it
// although the client keeps to its limit of streams. They go again on the same connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, rstStream, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(15000);

// A server that resets the first requests, after some headers if it is told to.
async function requestTo({ resets, headersFirst = false }, options) {
    const server = await createScriptedH2Server({
        onRequest({ n, conn, sid, bodyLen }) {
            if (n > resets) {
                conn.send(status(sid, 200), data(sid, String(bodyLen)));
            } else {
                conn.send(...headersFirst ? [ status(sid, 200) ] : [], rstStream(sid, ENHANCE_YOUR_CALM));
            }
        },
    });
    const result = { server };

    try {
        result.text = await (await fetch(server.url, { allowInsecure: true, signal, ...options })).text();
    } catch (e) {
        result.error = e;
    }

    server.close();

    return result;
}

const [ get, put, post, answered, always ] = await Promise.all([
    requestTo({ resets: 3 }),
    requestTo({ resets: 3 }, { method: 'PUT', body: 'hello' }),
    requestTo({ resets: 1 }, { method: 'POST', body: 'hello' }),
    requestTo({ resets: 1, headersFirst: true }),
    requestTo({ resets: Infinity }),
]);

assert.eq(get.text, '0', `GET is answered in the end (${get.error})`);
assert.eq(get.server.requests, 4);
assert.eq(get.server.connections, 1, 'all on one connection');

assert.eq(put.text, '5', `PUT is sent again with its body (${put.error})`);
assert.eq(put.server.connections, 1);

assert.ok(post.error instanceof TypeError, `POST is rejected with a TypeError (${post.error})`);
assert.ok(post.error.message.includes(`RST_STREAM, error ${ENHANCE_YOUR_CALM}`), post.error.message);
assert.eq(post.server.requests, 1, 'POST is not sent again');

assert.ok(answered.error, 'a response that breaks off is an error');
assert.eq(answered.server.requests, 1, 'not sent again once there was a response');

assert.ok(always.error instanceof TypeError, `rejected with a TypeError (${always.error})`);
assert.ok(always.error.message.includes(`RST_STREAM, error ${ENHANCE_YOUR_CALM}`), always.error.message);
assert.eq(always.server.requests, 11, 'sent 10 times more');
assert.eq(always.server.connections, 1);

done();
