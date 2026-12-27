// As many requests at once as the program likes share a connection, if the server has no
// limit. More than 50 used to end it, with all of them.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const REQUESTS = 150;

const { signal, done } = deadline(20000);
const waiting = [];
const server = await createScriptedH2Server({
    onRequest({ conn, sid }) {
        waiting.push(() => conn.send(status(sid, 200), data(sid, 'ok')));

        // All of them have to be there before the first gets its answer.
        if (waiting.length === REQUESTS) {
            waiting.forEach(answer => answer());
        }
    },
});

const answers = await Promise.all(Array.from({ length: REQUESTS },
    async () => (await fetch(server.url, { allowInsecure: true, signal })).text()));

assert.eq(answers, Array(REQUESTS).fill('ok'));
assert.eq(server.connections, 1);

done();
server.close();
