// Requests of a client that takes no answers still reach the handler, and leave the server free for other
// clients. All connections share the buffers for headers, 4 for each descriptor the process may open.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';
import { requestOverH3 } from './helpers/h3-client.js';

const DESCRIPTORS = 64;
const REQUESTS = 90; // on each connection
const CONNECTIONS = 4;

async function check(by) {
    const run = [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'serve-large.js') ];
    const server = neko.spawn(navigator.userAgentData.platform === 'Windows' ? run : [
        'sh', '-c', `ulimit -n ${DESCRIPTORS} && exec "$0" "$@"`, ...run,
    ], { stdout: 'pipe' });
    const { signal, done } = deadline(8000);

    try {
        const { value } = await server.stdout.getReader().read();
        const port = Number(new TextDecoder().decode(value));

        // One after another: requests that all arrive at once may find no buffer left, before the
        // server gets to the first of them.
        for (let i = 0; i < CONNECTIONS; i++) {
            await requestOverH3(port, { request: { path: '/large' }, stall: { by, requests: REQUESTS } });
        }

        let arrived;

        do {
            const res = await fetch(`https://127.0.0.1:${port}/count`, { allowInsecure: true, signal });

            arrived = Number(await res.text());
        } while (arrived < CONNECTIONS * REQUESTS);
    } finally {
        done();
        server.kill();
        await server.wait();
    }
}

assert.ok(CONNECTIONS * REQUESTS > 4 * DESCRIPTORS);

await check('ack');
await check('credit');
