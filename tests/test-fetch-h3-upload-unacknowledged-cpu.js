// QUIC sends only so much ahead of the server's acknowledgements. When none
// come, the rest of a body stays with the request, however much the server gave
// credit for: moving it to QUIC's queue meanwhile takes a CPU, and the memory.

import assert from 'neko:assert';

import { canMeasureCpu, cpuMs } from './helpers/cpu.js';
import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

const SIZE = 16 * 1024 * 1024 - 65536;
const SILENT_MS = 2000;

if (canMeasureCpu) {
    const { signal, done } = deadline(20000);
    const h3 = await serveH3ThroughRelay(() => new Response('ok'), { closeFirst: 'never' });
    const ac = new AbortController();
    const upload = h3.fetch('/', { method: 'POST', body: new Uint8Array(SIZE), signal: ac.signal }).catch(e => e);

    // more than the handshake takes: the body is on its way
    while (h3.relay.toServer < 10) {
        signal.throwIfAborted();
        await new Promise(r => setTimeout(r, 10));
    }

    const before = await cpuMs();

    await new Promise(r => setTimeout(r, SILENT_MS));

    const used = await cpuMs() - before;

    assert.ok(used < SILENT_MS / 4, `${used} ms of CPU in ${SILENT_MS} ms of silence`);

    ac.abort();
    assert.eq((await upload).name, 'AbortError');
    done();
    await h3.close();
}
