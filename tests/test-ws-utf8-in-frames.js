import assert from 'neko:assert';

import { receive } from './helpers/ws-receive.js';

// Only a whole text message has to be UTF-8, not each of its frames. A binary message and a Ping need not
// be, also if the Ping comes between the frames of a text.

const { messages, code, wasClean } = await receive([
    0x01, 1, 0xe2,
    0x89, 1, 0xff,
    0x80, 2, 0x82, 0xac,
    0x82, 1, 0xe2,
    0x81, 0,
    0x81, 1, 0x61,
    0x88, 2, 0x03, 0xe8,
], ws => {
    ws.binaryType = 'arraybuffer';
    ws.send('ready');
});

assert.eq(messages.map(data => typeof data === 'string' ? data : [ ...new Uint8Array(data) ]), [ '€', [ 0xe2 ], '', 'a' ]);
assert.eq({ code, wasClean }, { code: 1000, wasClean: true });
