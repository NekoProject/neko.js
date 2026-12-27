// An HTTP/3 upload that waits, for the server's acknowledgements or for credit,
// must sleep meanwhile. A UDP socket can always be written, so a client that
// polls for that while it waits takes a whole CPU.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const SIZE = 1024 * 1024;
const BLOCKED_MS = 2000;

// User and system time of this process, in ms. Linux counts it in 1/100 s.
async function cpuMs() {
    const stat = new TextDecoder().decode(await neko.readFile('/proc/self/stat'));
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');

    return (Number(fields[11]) + Number(fields[12])) * 10;
}

if (navigator.userAgentData.platform === 'Linux' && !neko.env.TJS_GC_STRESS) {
    const { signal, done } = deadline(20000);
    const h3 = await serveH3ThroughRelay(async (req, { httpVersion }) =>
        new Response(`${(await req.arrayBuffer()).byteLength} over ${httpVersion}`));

    assert.eq(await (await h3.fetch('/', { signal, method: 'POST', body: 'x' })).text(), '1 over 3');

    h3.relay.holdToClient = true;

    const upload = h3.fetch('/', { signal, method: 'POST', body: new Uint8Array(SIZE) });

    await new Promise(r => setTimeout(r, 200));

    const before = await cpuMs();

    await new Promise(r => setTimeout(r, BLOCKED_MS));

    const used = await cpuMs() - before;

    h3.relay.holdToClient = false;
    assert.eq(await (await upload).text(), `${SIZE} over 3`, 'the upload goes on');
    assert.ok(used < BLOCKED_MS / 4, `${used} ms of CPU in ${BLOCKED_MS} ms of waiting`);

    done();
    await h3.close();
}
