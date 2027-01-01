import assert from 'neko:assert';

import { CLOSE, closePayload } from './helpers/scripted-ws-peer.js';
import { receive, receiveInvalid } from './helpers/ws-receive.js';

// As in Node.js, a Close frame whose reason isn't UTF-8 fails the connection, and what the frame says isn't
// reported. That also goes for the answer to close().

const frame = reason => [ 0x80 | CLOSE, 2 + reason.length, ...closePayload(1000), ...reason ];

for (const [ name, reason ] of Object.entries({
    'no UTF-8 at all': [ 0xff ],
    'ends within a character': [ 0x61, 0xe2, 0x82 ],
})) {
    await receiveInvalid(name, frame(reason), { status: 1007, reason: 'bad utf8' });
    await receiveInvalid(`${name}, after close()`, frame(reason), { status: 1007, open: ws => ws.close(4001) });
}

const { code, reason, wasClean } = await receive(frame([ 0xe2, 0x82, 0xac ]));

assert.eq({ code, reason, wasClean }, { code: 1000, reason: '€', wasClean: true });
