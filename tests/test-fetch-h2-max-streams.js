// More requests than the server allows streams at once wait, and each goes as
// another one ends.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const MAX_STREAMS = 2;
const REQUESTS = 9;

const { signal, done } = deadline(10000);
let open = 0;
let most = 0;
const server = await createScriptedH2Server({
    maxStreams: MAX_STREAMS,
    onRequest({ conn, sid }) {
        most = Math.max(most, ++open);
        setTimeout(() => {
            open--;
            conn.send(status(sid, 200), data(sid, 'ok'));
        }, 20);
    },
});
const request = async () => (await fetch(server.url, { allowInsecure: true, signal })).text();

// the limit is known once the server's first frames came
await request();

const answers = await Promise.all(Array.from({ length: REQUESTS }, request));

assert.eq(answers, Array(REQUESTS).fill('ok'));
assert.eq(server.connections, 1);
assert.eq(most, MAX_STREAMS);

done();
server.close();
