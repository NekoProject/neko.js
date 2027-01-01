import assert from 'neko:assert';

import { CLOSE, closePayload } from './helpers/scripted-ws-peer.js';
import { receive, receiveInvalid } from './helpers/ws-receive.js';

// As in Node.js, a Close frame with a code that may not be sent fails the connection, and what the frame
// says isn't reported.

const frame = payload => [ 0x80 | CLOSE, payload.length, ...payload ];

for (const code of [ 0, 999, 1005, 1015, 1016, 2999, 5000 ]) {
    await receiveInvalid(`code ${code}`, frame(closePayload(code, 'a')), { reason: 'bad status' });
}

await receiveInvalid('half a code', frame([ 3 ]), { reason: 'bad status' });

for (const code of [ 1000, 1014, 3000, 4999 ]) {
    const result = await receive(frame(closePayload(code, 'a')));

    assert.eq({ code: result.code, reason: result.reason, wasClean: result.wasClean }, { code, reason: 'a', wasClean: true });
    assert.eq(result.answers, [ { code, reason: 'a' } ]);
}
