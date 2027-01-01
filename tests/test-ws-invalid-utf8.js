import { receiveInvalid } from './helpers/ws-receive.js';

// As in Node.js, a text message that isn't UTF-8 fails the connection.

for (const [ name, bytes, messages ] of [
    [ 'no UTF-8 at all', [ 0x81, 1, 0xff ] ],
    [ 'overlong', [ 0x81, 2, 0xc0, 0x80 ] ],
    [ 'a surrogate', [ 0x81, 3, 0xed, 0xa0, 0x80 ] ],
    [ 'over U+10FFFF', [ 0x81, 4, 0xf4, 0x90, 0x80, 0x80 ] ],
    [ 'ends within a character', [ 0x81, 2, 0xe2, 0x82 ] ],
    [ 'ends within a character, in two frames', [ 0x01, 1, 0xe2, 0x80, 1, 0x82 ] ],
    [ 'ends within a character, with an empty frame', [ 0x01, 1, 0xe2, 0x80, 0 ] ],
    [ 'the second frame breaks a character', [ 0x01, 1, 0xe2, 0x80, 1, 0x41 ] ],
    [ 'between valid messages', [ 0x81, 1, 0x61, 0x81, 1, 0xff, 0x81, 1, 0x62 ], [ 'a' ] ],
]) {
    await receiveInvalid(name, bytes, { messages, status: 1007, reason: 'bad utf8' });
}
