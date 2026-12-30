// More requests than the server allows streams at once wait on its connection. If that is cut,
// those that wait share a new one, in the order they were made, and do not each make their own.
// Those that were sent fail, as the server may have acted on them.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, goaway, status } from './helpers/scripted-h2-server.js';

const MAX_STREAMS = 4;
const numbers = Array.from({ length: 50 }, (_, i) => i);
const cuts = {
    'closed': conn => conn.close(),
    'GOAWAY with an error': conn => conn.send(goaway(0, ENHANCE_YOUR_CALM)),
};

for (const [ how, cut ] of Object.entries(cuts)) {
    for (const method of [ 'GET', 'POST' ]) {
        const what = `${how}, ${method}`;
        const { signal, done } = deadline(10000);
        const order = [];
        const server = await createScriptedH2Server({
            maxStreams: MAX_STREAMS,
            onRequest({ conn, sid, block }) {
                order.push(Number(/\/\?(\d+);/.exec(new TextDecoder().decode(block))[1]));

                if (conn.id > 1) {
                    conn.send(status(sid, 200), data(sid, 'ok'));
                } else if (order.length === MAX_STREAMS) {
                    cut(conn);
                }
            },
        });
        const body = method === 'POST' ? 'x' : undefined;
        const answers = await Promise.all(numbers.map(async i => {
            try {
                return await (await fetch(`${server.url}?${i};`, { method, body, allowInsecure: true, signal })).text();
            } catch (e) {
                return e.name;
            }
        }));

        assert.eq(answers, numbers.map(i => i < MAX_STREAMS ? 'TypeError' : 'ok'), what);
        assert.eq(order, numbers, `${what}: sent once, in order`);
        assert.eq(server.connections, 2, `${what}: connections`);

        done();
        server.close();
    }
}
