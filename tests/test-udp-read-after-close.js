// Reading the message that was still in the stream when a UDPSocket was closed
// started to receive again, on a new socket that kept the program running.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { openFds } from './helpers/open-fds.js';

const fds = await openFds();
const socket = new UDPSocket({ localAddress: '127.0.0.1' });
const { readable, writable, localAddress: remoteAddress, localPort: remotePort } = await socket.opened;

await writable.getWriter().write({ data: Uint8Array.of(42), remoteAddress, remotePort });

// Nothing tells when a message is in the stream without reading it.
for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
}

socket.close();

const { signal, done } = deadline(5000);
const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const reader = readable.getReader();
const { value } = await Promise.race([ reader.read(), aborted ]);

assert.eq(value.data[0], 42, 'the message is still there');
await Promise.race([ reader.read().catch(() => {}), aborted ]);
assert.eq(await openFds(), fds, 'no file descriptor is left open');
done();
