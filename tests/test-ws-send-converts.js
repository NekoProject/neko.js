import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// send() makes a string of everything that is neither binary data nor a Blob.

const { server, wsUrl } = createEchoServer();
const values = [
    [ 0, '0' ],
    [ false, 'false' ],
    [ NaN, 'NaN' ],
    [ null, 'null' ],
    [ undefined, 'undefined' ],
    [ [ 1, 2 ], '1,2' ],
    [ { toString: () => 'obj' }, 'obj' ],
    [ new SharedArrayBuffer(3), '[object SharedArrayBuffer]' ],
    [ '', '' ],
];
const received = [];
const ws = new WebSocket(wsUrl);

try {
    assert.throws(() => ws.send(Symbol('s')), TypeError, 'converted before the state is looked at');
    assert.throws(() => ws.send(1), DOMException, 'not open yet');

    await new Promise(resolve => ws.addEventListener('open', resolve));

    assert.throws(() => ws.send(), TypeError, 'no argument');
    assert.throws(() => ws.send(Symbol('s')), TypeError, 'a symbol');

    const done = new Promise((resolve, reject) => {
        ws.onmessage = event => received.push(event.data) === values.length && resolve();
        ws.onclose = () => reject(new Error(`closed after ${received.length} messages`));
    });

    for (const [ value ] of values) {
        ws.send(value);
    }

    await done;
    assert.eq(received, values.map(([ , expected ]) => expected));
} finally {
    ws.close();
    await server.close();
}
