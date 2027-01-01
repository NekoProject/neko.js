// Thousands of requests with the same AbortSignal cost about as much as without one.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';

const COUNT = 4000;

if (canMeasureCpu) {
    const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response('ok') });
    const url = `http://127.0.0.1:${server.port}/`;

    const cpuFor = async (count, signal) => {
        const before = await cpuMs();

        await Promise.all(Array.from({ length: count }, async () => {
            assert.eq(await (await fetch(url, { signal })).text(), 'ok');
        }));

        return await cpuMs() - before;
    };

    await cpuFor(500);

    const without = await cpuFor(COUNT);
    const shared = await cpuFor(COUNT, new AbortController().signal);

    // It was over 3 times as much when adding a listener searched all the others.
    assert.ok(shared < 2 * without, `${without} ms of CPU without a signal, ${shared} ms with one`);

    await server.close();
}
