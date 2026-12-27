// A client may go away in the middle of a response over HTTP/3, without a word.
// Until the connection is given up, the server must sleep: what it has left to
// send waits for the client's acknowledgements, not for the UDP socket.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const SIZE = 100 * 1024;
const BLOCKED_MS = 2000;

if (canMeasureCpu) {
    const { signal, done } = deadline(20000);
    const h3 = await serveH3ThroughRelay((req, { httpVersion }) => {
        if (new URL(req.url).pathname === '/version') {
            return new Response(httpVersion);
        }

        h3.relay.holdToServer = true;

        return new Response(new Uint8Array(SIZE));
    });

    assert.eq(await (await h3.fetch('/version', { signal })).text(), '3');

    const response = h3.fetch('/', { signal }).then(r => r.arrayBuffer());

    await new Promise(r => setTimeout(r, 200));

    const before = await cpuMs();

    await new Promise(r => setTimeout(r, BLOCKED_MS));

    const used = await cpuMs() - before;

    h3.relay.holdToServer = false;
    assert.eq((await response).byteLength, SIZE, 'the response goes on');
    assert.ok(used < BLOCKED_MS / 4, `${used} ms of CPU in ${BLOCKED_MS} ms of waiting`);

    done();
    await h3.close();
}
