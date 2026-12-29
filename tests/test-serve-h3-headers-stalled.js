// Requests whose headers never end leave the server free for other clients. All connections share the
// buffers for headers, 4 for each descriptor the process may open. As such a request keeps its buffer,
// a few connections could take all of them.

import assert from 'neko:assert';
import path from 'neko:path';

import { requestOverH3 } from './helpers/h3-client.js';

const DESCRIPTORS = 64;
const HALF_POSTS = 40; // on each connection
const CONNECTIONS = 8;

async function check(fin) {
    const server = neko.spawn([
        'sh', '-c', `ulimit -n ${DESCRIPTORS} && exec "$0" "$@"`, neko.exePath, 'run',
        path.join(import.meta.dirname, 'helpers', 'serve-upload-count.js'), 'http3',
    ], { stdout: 'pipe' });

    try {
        const { value } = await server.stdout.getReader().read();
        const port = Number(new TextDecoder().decode(value));

        for (let i = 0; i < CONNECTIONS; i++) {
            const request = { halfPosts: { count: HALF_POSTS, fin } };
            const { body, reset } = await requestOverH3(port, { request });

            assert.eq(reset ?? body, '0', `the GET of connection ${i}, ${fin ? 'with' : 'without'} FIN`);
        }
    } finally {
        server.kill();
        await server.wait();
    }
}

if (navigator.userAgentData.platform !== 'Windows') {
    assert.ok(CONNECTIONS * HALF_POSTS > 4 * DESCRIPTORS);

    await check(false);
    // A FIN that arrives early doesn't mean that the server has all of the request.
    await check(true);
}
