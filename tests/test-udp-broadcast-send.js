import assert from 'tjs:assert';

import { subnetBroadcast } from './helpers/udp-broadcast.js';

const addr = subnetBroadcast();

if (!addr) {
    console.log('Skipping test: no non-internal IPv4 interface');
} else {
    const sock = new UDPSocket({ localAddress: '0.0.0.0', broadcast: true });
    const { writable } = await sock.opened;
    const writer = writable.getWriter();

    // Rejects if the message can't be sent.
    await writer.write({ data: new Uint8Array([ 1 ]), remoteAddress: addr, remotePort: 9 });

    sock.close();
}
