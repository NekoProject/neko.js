import assert from 'neko:assert';

import { createWsPeerServer } from './scripted-ws-peer.js';

// What a WebSocket makes of these bytes from a server that then leaves the connection open:
//   messages, events  the data of its messages, and its other events with the readyState
//   code, reason, wasClean
//   answers           what the server gets after that, { code, reason } for a Close frame
//   seconds           from the bytes until the close event
// The server sends them once it has got the first frame, so open(ws) has to send one.
export async function receive(bytes, open = ws => ws.send('ready')) {
    const answered = Promise.withResolvers();
    let start;
    const server = await createWsPeerServer(async peer => {
        await peer.next();
        start = performance.now();
        await peer.write(new Uint8Array(bytes));
        answered.resolve(await peer.rest());
    });

    try {
        const ws = new WebSocket(server.url);
        const messages = [];
        const events = [];

        ws.onopen = () => open(ws);
        ws.onmessage = ({ data }) => messages.push(data);
        ws.onerror = ({ message }) => events.push(`error ${ws.readyState}: ${message}`);

        const { code, reason, wasClean } = await new Promise(resolve => ws.onclose = resolve);
        const seconds = (performance.now() - start) / 1000;

        events.push(`close ${ws.readyState}`);

        return { messages, events, code, reason, wasClean, answers: await answered.promise, seconds };
    } finally {
        server.close();
    }
}

// The bytes have to make the WebSocket fail the connection at once. It tells the server why, with this status
// and reason, unless open() has closed the WebSocket already: then there is no reason to give here.
export async function receiveInvalid(name, bytes, { status = 1002, reason, messages = [], open }) {
    const { seconds, ...result } = await receive(bytes, open);

    assert.eq(result, {
        messages,
        events: [ `error 3: closing with ws status ${status}`, 'close 3' ],
        code: 1006,
        reason: '',
        wasClean: false,
        answers: reason === undefined ? [] : [ { code: status, reason } ],
    }, name);
    // Without an answer to its Close frame, it used to wait for 15 seconds.
    assert.ok(seconds < 10, `${name}: took ${seconds} s`);
}
