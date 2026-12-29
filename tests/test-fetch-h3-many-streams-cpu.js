// Requests over HTTP/3 share a connection. What thousands of them at once cost must grow with
// their number, not with its square.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';
import { bytes } from './helpers/quic-crypto.js';

const FEW = 1000;
const MANY = 6 * FEW;
const PER_PACKET = 60;

const CONTROL = [ 3, bytes(0x00, 0x04, 0 /* no settings */) ];
const RESPONSE = bytes(1, 3, 0, 0, 0xd9 /* :status 200 */, 0, 2, 'ok');

if (canMeasureCpu) {
    let expected = 1;
    let waiting = [];

    // Answers once all requests are there, so that all streams are open at once.
    const h3 = await serveH3ThroughRelay(() => new Response('not the scripted server'), {
        async closeFirst(id, write) {
            if (id === 0) {
                await write(CONTROL);
            }

            waiting.push([ id, RESPONSE, true ]);

            if (waiting.length === expected) {
                for (let i = 0; i < expected; i += PER_PACKET) {
                    await write(...waiting.slice(i, i + PER_PACKET));
                }

                waiting = [];
            }
        },
    });

    const cpuFor = async count => {
        expected = count;

        const before = await cpuMs();

        await Promise.all(Array.from({ length: count }, async () => {
            assert.eq(await (await h3.fetch('/')).text(), 'ok');
        }));

        return await cpuMs() - before;
    };

    await cpuFor(1);
    await cpuFor(FEW);

    const few = await cpuFor(FEW);
    const many = await cpuFor(MANY);

    assert.eq(h3.relay.ports.length, 1, 'connections');
    // 6 times as much is what it should be. With a cost for each pair of streams it was over 12.
    assert.ok(many < 9 * few, `${few} ms of CPU for ${FEW} requests, ${many} ms for ${MANY}`);

    await h3.close();
}
