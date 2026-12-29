// A client may send the first part of the headers of many requests, and then the rest of each. Some do
// when the headers don't fit into a packet. None of these requests may be refused.

import assert from 'neko:assert';
import path from 'neko:path';

import { deadline } from './helpers/deadline.js';
import { requestOverH3 } from './helpers/h3-client.js';

const REQUESTS = 100;

const { signal, done } = deadline(15000);
const server = neko.spawn([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'serve-upload-count.js'), 'http3',
], { stdout: 'pipe' });

try {
    const { value } = await server.stdout.getReader().read();
    const port = Number(new TextDecoder().decode(value));

    let { body } = await requestOverH3(port, { request: { halfPosts: { count: REQUESTS, finish: true } } });

    while (Number(body) < REQUESTS) {
        signal.throwIfAborted();
        ({ body } = await requestOverH3(port));
    }

    assert.eq(body, String(REQUESTS), 'requests that arrived');
} finally {
    done();
    server.kill();
    await server.wait();
}
