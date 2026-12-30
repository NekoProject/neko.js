// fetch() does not send a POST again that was reset, unless the server says it did nothing with
// it. The more of them go before the first is answered, the fewer are reset by a server like
// Node's, so they do not wait for each other.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const REQUESTS = 250;

const { signal, done } = deadline(10000);
let waiting = [];
const server = await createScriptedH2Server({
    answerPings: false,
    onRequest({ conn, sid }) {
        waiting.push(() => conn.send(status(sid, 200), data(sid, 'ok')));

        if (waiting.length === REQUESTS) {
            waiting.forEach(answer => answer());
            waiting = [];
        }
    },
});

// There is no connection yet, and then there is one.
for (let round = 0; round < 2; round++) {
    assert.eq(await Promise.all(Array.from({ length: REQUESTS },
        async () => (await fetch(server.url, { method: 'POST', body: 'x', allowInsecure: true, signal })).text())),
    Array(REQUESTS).fill('ok'));
}

assert.eq(server.connections, 1);

done();
server.close();
