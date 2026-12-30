// The server of an HTTP/2 connection says over and over that the client may send a little more
// on it. What that costs must not depend on how many uploads wait for it.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, windowUpdate } from './helpers/scripted-h2-server.js';

const WINDOW = 65535; // what the client may send before the server allows more
const FEW = 100;
const MANY = 25 * FEW;
const SIZE = 10000;
const UPDATES = 800;
const BIT = 100;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// CPU time for UPDATES times a little more credit while `count` uploads wait for it.
async function cpuFor(count) {
    const { signal, done } = deadline(60000);
    const over = new AbortController();
    const uploads = [];
    const server = await createScriptedH2Server({ credit: false, onHeaders: req => uploads.push(req) });
    const until = async bytes => {
        while (uploads.length < count || uploads.reduce((n, u) => n + u.bodyLen, 0) < bytes) {
            signal.throwIfAborted();
            await sleep(10);
        }
    };

    const init = { method: 'POST', body: new Uint8Array(SIZE), allowInsecure: true, signal: over.signal };
    const answers = Array.from({ length: count }, () => fetch(server.url, init).catch(e => e.name));

    await until(WINDOW);

    const before = await cpuMs();

    for (let i = 0; i < UPDATES; i++) {
        uploads[0].conn.send(windowUpdate(0, BIT));
        await sleep(1);
    }

    await until(WINDOW + UPDATES * BIT);

    const cpu = await cpuMs() - before;

    assert.eq(server.connections, 1);

    over.abort();
    assert.eq(await Promise.all(answers), Array(count).fill('AbortError'));
    done();
    server.close();

    return cpu;
}

if (canMeasureCpu) {
    const few = await cpuFor(FEW);
    const many = await cpuFor(MANY);

    // The same is what it should be, 25 times as much what it must not be.
    assert.ok(many < 2 * few, `${few} ms of CPU with ${FEW} uploads, ${many} ms with ${MANY}`);
}
