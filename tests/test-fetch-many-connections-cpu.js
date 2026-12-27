// Every request over HTTP/1.1 that finds the others busy opens a connection. What
// that costs must grow with the number of connections, not with its square.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';

const FEW = 800;
const MANY = 4 * FEW;

if (canMeasureCpu) {
    let expected, arrived, all;

    // Answers once all requests are there, so that each has its own connection.
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch: async () => {
            if (++arrived === expected) {
                all.resolve();
            }

            await all.promise;

            return new Response('ok');
        },
    });

    const cpuFor = async count => {
        expected = count;
        arrived = 0;
        all = Promise.withResolvers();

        const before = await cpuMs();

        await Promise.all(Array.from({ length: count }, async () => {
            assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/`)).text(), 'ok');
        }));

        return await cpuMs() - before;
    };

    await cpuFor(FEW);

    const few = await cpuFor(FEW);
    const many = await cpuFor(MANY);

    // 4 times as much is what it should be, 16 times what it must not be.
    assert.ok(many < 7 * few, `${few} ms of CPU for ${FEW} requests, ${many} ms for ${MANY}`);

    await server.close();
}
