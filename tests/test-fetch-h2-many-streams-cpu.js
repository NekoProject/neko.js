// Requests over HTTP/2 share a connection. What thousands of them at once cost must grow with
// their number, not with its square.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const FEW = 1000;
const MANY = 5 * FEW;

if (canMeasureCpu) {
    let expected;
    let waiting = [];

    // Answers once all requests are there, so that all streams are open at once.
    const server = await createScriptedH2Server({
        onRequest({ conn, sid }) {
            waiting.push(() => conn.send(status(sid, 200), data(sid, 'ok')));

            if (waiting.length === expected) {
                waiting.forEach(answer => answer());
                waiting = [];
            }
        },
    });

    const cpuFor = async count => {
        expected = count;

        const before = await cpuMs();

        await Promise.all(Array.from({ length: count }, async () => {
            assert.eq(await (await fetch(server.url, { allowInsecure: true })).text(), 'ok');
        }));

        return await cpuMs() - before;
    };

    await cpuFor(FEW);

    const few = await cpuFor(FEW);
    const many = await cpuFor(MANY);

    assert.eq(server.connections, 1);
    // 5 times as much is what it should be, 25 times what it must not be.
    assert.ok(many < 9 * few, `${few} ms of CPU for ${FEW} requests, ${many} ms for ${MANY}`);

    server.close();
}
