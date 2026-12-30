// A burst of POSTs goes at once, also if a few other requests are open. After many GETs that the
// server has not answered yet it does not: their answers may be why the server resets the POSTs,
// and after 100 resets in a row Node's server ends the connection, also for the GETs.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(15000);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// How many requests the server gets before it answers any, or a PING.
async function atOnce(server, first, second) {
    const before = server.requests;
    const request = async ({ method, body }) => (await fetch(server.url, { method, body, allowInsecure: true, signal })).text();
    const all = first.map(request);

    await sleep(20); // a request with a body is on its way a little later than one without
    all.push(...second.map(request));

    // as many as there will be
    for (let seen; seen !== server.requests || seen === before;) {
        seen = server.requests;
        await sleep(200);
    }

    const count = server.requests - before;

    server.answer();
    assert.eq(await Promise.all(all), all.map(() => 'ok'));

    return count;
}

const get = n => Array(n).fill({ method: 'GET' });
const post = n => Array(n).fill({ method: 'POST', body: 'x' });

for (const [ first, second, expected, held ] of [
    [ get(5), post(150), 155 ],
    [ get(50), post(150), 100 ],
    [ post(150), get(50), 150 ],
    [ post(150), get(50), 150, true ],
]) {
    let waiting = [];
    let answering;
    const server = await createScriptedH2Server({
        answerPings: false,
        onRequest({ conn, sid }) {
            const answer = () => conn.send(status(sid, 200), data(sid, 'ok'));

            if (held && sid === 1) {
                conn.send(status(sid, 200), data(sid, 'this does not end', false));
            } else if (answering) {
                answer();
            } else {
                waiting.push(answer);
            }
        },
    });

    server.answer = () => {
        answering = true;
        waiting.forEach(answer => answer());
    };

    if (held) {
        await fetch(server.url, { allowInsecure: true, signal });
    }

    // There is no connection yet, unless a response is held, and then there is one.
    for (let round = 0; round < 2; round++) {
        waiting = [];
        answering = false;
        assert.eq(await atOnce(server, first, second), expected,
            `${first.length} ${first[0].method} first, round ${round}`);
    }

    assert.eq(server.connections, 1);
    server.close();
}

done();
