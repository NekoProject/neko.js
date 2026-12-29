// After ENHANCE_YOUR_CALM, fewer requests go at once. A response that does not end, such as
// that of an EventSource, must not make the others wait for good.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, rstStream, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
const server = await createScriptedH2Server({
    onRequest({ n, conn, sid }) {
        if (n === 1) {
            conn.send(status(sid, 200), data(sid, 'open', false));
        } else if (n === 2) {
            conn.send(rstStream(sid, ENHANCE_YOUR_CALM));
        } else {
            conn.send(status(sid, 200), data(sid, 'ok'));
        }
    },
});
const request = () => fetch(server.url, { allowInsecure: true, signal });
const reader = (await request()).body.getReader();

await reader.read();

// the first of these is reset
assert.eq(await (await request()).text(), 'ok');
assert.eq(await (await request()).text(), 'ok');
assert.eq(server.connections, 1);

await reader.cancel();
done();
server.close();
