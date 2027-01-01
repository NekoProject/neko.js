import { receiveInvalid } from './helpers/ws-receive.js';

// As in Node.js, a server that breaks the protocol fails the connection at once, also if it leaves the
// connection open. Nothing that it sends after that arrives.

for (const [ name, bytes, reason, status ] of [
    [ 'opcode 15', [ 0x8f, 0 ], 'bad opc' ],
    [ 'opcode 3', [ 0x83, 0 ], 'bad opc' ],
    [ 'a mask', [ 0x81, 0x81, 0, 0, 0, 0, 0x61 ], 'srv mask' ],
    [ 'RSV1', [ 0xc1, 1, 0x61 ], 'rsv bits' ],
    [ 'a continuation of nothing', [ 0x80, 1, 0x61 ], 'bad cont' ],
    [ 'a message within another', [ 0x01, 1, 0x61, 0x81, 1, 0x62 ], 'bad fin' ],
    [ 'a Ping in two frames', [ 0x09, 0 ], 'frag ctl' ],
    [ 'a Ping of 126 bytes', [ 0x89, 126, 0, 126 ], 'ctl len' ],
    [ 'a length over 63 bits', [ 0x82, 127, 0x80, 0, 0, 0, 0, 0, 0, 1 ], 'bad len' ],
    [ 'a length of 2^62', [ 0x82, 127, 0x40, 0, 0, 0, 0, 0, 0, 0 ], 'huge frame', 1009 ],
]) {
    await receiveInvalid(name, [ 0x81, 1, 0x31, ...bytes, 0x81, 1, 0x32 ], {
        messages: [ '1' ],
        status,
        reason,
    });
}
