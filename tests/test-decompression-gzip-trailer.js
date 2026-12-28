import assert from 'neko:assert';
import { gzip } from './helpers/gzip.js';

// The checksum and the length at the end of gzip data count wherever the data is cut.

const data = await gzip('sample');

for (let at = 1; at <= 8; at++) {
    const damaged = data.slice();

    damaged[damaged.length - at] ^= 1;

    for (let cut = 0; cut <= 9; cut++) {
        const input = new ReadableStream({
            start(controller) {
                controller.enqueue(damaged.slice(0, damaged.length - cut));
                controller.enqueue(damaged.slice(damaged.length - cut));
                controller.close();
            },
        });
        const output = input.pipeThrough(new DecompressionStream('gzip'));
        const result = await new Response(output).text().catch(e => e);

        assert.ok(result instanceof TypeError, `byte -${at} damaged, cut at -${cut}: ${result}`);
    }
}
