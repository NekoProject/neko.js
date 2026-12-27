import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// Messages arrive in the order of the send() calls, though a Blob takes time to be read.

const { server, wsUrl } = createEchoServer();
const ws = new WebSocket(wsUrl);
const received = [];

ws.binaryType = 'arraybuffer';

try {
    await new Promise(resolve => ws.addEventListener('open', resolve));

    const bytes = new Uint8Array([ 0, 1, 2, 3 ]);
    const big = 1 << 20;

    ws.send('0');
    ws.send(new Blob([ 'A' ]));
    ws.send('é');
    ws.send(bytes.subarray(1, 3));
    ws.send(bytes.buffer);
    bytes.fill(9);
    ws.send(new Blob([ new Uint8Array(big) ]));
    ws.send(new Blob([]));
    ws.send('end');

    assert.eq(ws.bufferedAmount, 1 + 1 + 2 + 2 + 4 + big + 3, 'all of it is buffered');

    await new Promise((resolve, reject) => {
        ws.onclose = () => reject(new Error(`closed after ${received.length} messages`));
        ws.onmessage = ({ data }) => {
            received.push(typeof data === 'string' ? data : data.byteLength > 4 ? data.byteLength : [ ...new Uint8Array(data) ]);

            if (data === 'end') {
                resolve();
            }
        };
    });

    assert.eq(received, [ '0', [ 65 ], 'é', [ 1, 2 ], [ 0, 1, 2, 3 ], big, [], 'end' ]);
    assert.eq(ws.bufferedAmount, 0, 'nothing is buffered');

    // The queue is empty again: a string does not wait.
    ws.send('last');
    assert.eq((await new Promise(resolve => {
        ws.onmessage = resolve;
    })).data, 'last');
} finally {
    ws.onclose = null;
    ws.close();
    await server.close();
}
