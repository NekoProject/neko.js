// A server can end each HTTP/2 connection with a GOAWAY after so many requests, as nginx does
// with keepalive_requests. More requests than it takes on one, made at once, share the next
// connection each time, and do not each make their own. None is overtaken by so many others
// that it has to wait for yet another connection.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, goaway, status } from './helpers/scripted-h2-server.js';

const PER_CONNECTION = 20;
const numbers = Array.from({ length: 200 }, (_, i) => i);

for (const method of [ 'GET', 'POST' ]) {
    const { signal, done } = deadline(10000);
    const takenOn = [];
    const server = await createScriptedH2Server({
        maxStreams: PER_CONNECTION,
        onRequest({ conn, sid, block }) {
            conn.taken ??= 0;

            // Those that were on their way when the GOAWAY went are not answered.
            if (conn.taken === PER_CONNECTION) {
                return;
            }

            const i = Number(/\/\?(\d+);/.exec(new TextDecoder().decode(block))[1]);

            takenOn[i] = takenOn[i] ? 'twice' : conn.id;
            conn.send(status(sid, 200), data(sid, 'ok'));

            if (++conn.taken === PER_CONNECTION) {
                conn.send(goaway(sid));
            }
        },
    });
    const body = method === 'POST' ? 'x' : undefined;
    const answers = await Promise.all(numbers.map(async i => {
        try {
            return await (await fetch(`${server.url}?${i};`, { method, body, allowInsecure: true, signal })).text();
        } catch (e) {
            return e.message;
        }
    }));

    assert.eq(answers, numbers.map(() => 'ok'), method);
    assert.eq(takenOn, numbers.map(i => Math.floor(i / PER_CONNECTION) + 1), `${method}: taken on`);
    assert.eq(server.connections, numbers.length / PER_CONNECTION, `${method}: connections`);

    done();
    server.close();
}
