// Uploads that wait for credit of their HTTP/2 connection get it in turns, also when the server
// gives it bit by bit, and one that is aborted meanwhile does not hold up the others.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

const WINDOW = 65535; // what the client may send before the server allows more
const UPLOADS = 9;
const SIZE = 30000;
const BIT = 100;

const { signal, done } = deadline(20000);
const uploads = [];
const sent = () => uploads.reduce((n, u) => n + u.bodyLen, 0);
let resets = 0;
const server = await createScriptedH2Server({
    credit: false,
    onHeaders: req => uploads.push(req),
    onRequest: ({ conn, sid }) => conn.send(status(sid, 200), data(sid, 'ok')),
    onReset: () => resets++,
});
const until = async condition => {
    while (!condition()) {
        signal.throwIfAborted();
        await new Promise(r => setTimeout(r, 5));
    }
};
let last; // the upload that sent something last

// Servers give a stream its credit back as well, which does not make it its turn again.
const give = async credit => {
    const before = uploads.map(u => u.bodyLen);
    const total = sent() + credit;

    uploads[0].conn.send(new Uint8Array([
        ...last ? windowUpdate(last.sid, BIT) : [],
        ...windowUpdate(0, credit),
    ]));
    await until(() => sent() === total);
    last = uploads.find((u, i) => u.bodyLen !== before[i]);
};

const body = new Uint8Array(SIZE);
const aborts = Array.from({ length: UPLOADS }, () => new AbortController());
const answers = aborts.map(async a => {
    const init = { method: 'POST', body, allowInsecure: true, signal: AbortSignal.any([ signal, a.signal ]) };

    return (await fetch(server.url, init)).text();
});

await until(() => uploads.length === UPLOADS && sent() === WINDOW);

const waiting = uploads.filter(u => u.bodyLen < SIZE);
const round = async () => {
    const before = waiting.map(u => u.bodyLen);

    for (let i = 0; i < waiting.length; i++) {
        await give(BIT);
    }

    assert.eq(waiting.map((u, i) => u.bodyLen - before[i]), waiting.map(() => BIT));
};

assert.ok(waiting.length > 5);
await round();
await round();

// The one whose turn is next goes away.
const gone = waiting.shift();
const index = uploads.indexOf(gone);

aborts[index].abort();
assert.eq(await answers[index].catch(e => e.name), 'AbortError');
await until(() => resets === 1);
await round();

await give(waiting.reduce((n, u) => n + SIZE - u.bodyLen, 0));
assert.eq(await Promise.all(answers.filter((_, i) => i !== index)), Array(UPLOADS - 1).fill('ok'));
assert.eq(server.connections, 1);

done();
server.close();
