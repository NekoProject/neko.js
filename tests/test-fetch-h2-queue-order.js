// Requests that wait for a stream go before those made after them, also if there is room for a
// new one when it is made: a stream was just answered, or it is a POST, which waits for less.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const { signal, done } = deadline(10000);
const sleep = ms => new Promise(r => setTimeout(r, ms));

for (const method of [ 'GET', 'POST' ]) {
    const order = [];
    const waiting = [];
    let answering = false;
    const server = await createScriptedH2Server({
        answerPings: false,
        onRequest({ conn, sid, block }) {
            order.push(Number(/\/\?(\d+);/.exec(new TextDecoder().decode(block))[1]));

            const answer = () => conn.send(status(sid, 200), data(sid, 'ok'));

            answering ? answer() : waiting.push({ conn, sid, answer });
        },
    });
    let made = 0;
    const request = (method, body) => fetch(`${server.url}?${made++};`, { method, body, allowInsecure: true, signal });
    const text = async response => (await response).text();
    const all = Array.from({ length: 150 }, () => request(method, method === 'POST' ? 'x' : undefined));

    while (order.length < (method === 'POST' ? 150 : 100)) {
        await sleep(10);
    }

    if (method === 'GET') {
        // room for one more, while 50 wait
        waiting[0].conn.send(status(waiting[0].sid, 200));
        await all[0];
        all.push(request('GET'));
    } else {
        all.push(request('GET'));
        await sleep(20);
        all.push(request('POST', 'x'));
    }

    await sleep(100);
    answering = true;
    waiting.forEach(({ conn, sid, answer }, i) => method === 'GET' && i === 0 ? conn.send(data(sid, 'ok')) : answer());
    assert.eq(await Promise.all(all.map(text)), all.map(() => 'ok'));
    assert.eq(order, all.map((_, i) => i), `${method}s first`);
    server.close();
}

done();
