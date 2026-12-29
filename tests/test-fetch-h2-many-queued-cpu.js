// Requests over HTTP/2 wait if there are more than the server allows streams at once. What
// thousands of them cost must grow with their number, not with its square.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const FEW = 800;
const MANY = 8 * FEW;

if (canMeasureCpu) {
    const server = await createScriptedH2Server({
        maxStreams: 100,
        onRequest: ({ conn, sid }) => conn.send(status(sid, 200), data(sid, 'ok')),
    });

    const cpuFor = async count => {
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
    // 8 times as much is what it should be, 64 times what it must not be.
    assert.ok(many < 12 * few, `${few} ms of CPU for ${FEW} requests, ${many} ms for ${MANY}`);

    server.close();
}
