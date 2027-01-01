import { CLOSE, closePayload } from './helpers/scripted-ws-peer.js';
import { receiveInvalid } from './helpers/ws-receive.js';

// After close(), a WebSocket waits for the server's Close frame. One that breaks the protocol ends that at
// once, and is no answer.

const frame = payload => [ 0x80 | CLOSE, payload.length, ...payload ];

for (const [ name, bytes ] of Object.entries({
    'opcode 15': [ 0x8f, 0 ],
    'a mask': [ 0x88, 0x80, 0, 0, 0, 0 ],
    'code 999': frame(closePayload(999)),
    'half a code': frame([ 3 ]),
})) {
    // The server already has the Close frame of close().
    await receiveInvalid(name, bytes, { open: ws => ws.close(4001) });
}
