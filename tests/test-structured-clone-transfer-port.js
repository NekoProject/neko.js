import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// structuredClone() can transfer ports. As with postMessage(), the copy has a new object
// wherever the port was, and the old object no longer works.

const { signal, done } = deadline(30_000);
const channels = Array.from({ length: 4 }, () => new MessageChannel());
const [ a, b, c, d ] = channels.map(({ port2 }) => port2);

function nextMessage(port) {
    const { promise, resolve, reject } = Promise.withResolvers();

    signal.addEventListener('abort', () => reject(signal.reason));
    port.onmessage = e => resolve(e.data);

    return promise;
}

async function assertConnected(port1, port2, message) {
    const forth = nextMessage(port2);

    port1.postMessage('forth');
    assert.eq(await forth, 'forth', message);

    const back = nextMessage(port1);

    port2.postMessage('back');
    assert.eq(await back, 'back', message);
}

const isDetached = port => {
    try {
        structuredClone(null, { transfer: [ port ] });
    } catch (error) {
        return error.name === 'DataCloneError';
    }

    return false;
};

// Several ports, not in the order of the transfer list, next to other objects.
const { buffer } = new Uint8Array([ 1, 2, 3 ]);
const shared = { n: 1 };
const value = {
    list: [ c, shared, a, a ],
    map: new Map([ [ b, c ] ]),
    set: new Set([ b ]),
    shared,
    view: new Uint8Array(buffer, 1),
};

value.self = value;

const copy = structuredClone(value, { transfer: [ a, buffer, b, c ] });
const [ c2, , a2 ] = copy.list;
const [ [ b2 ] ] = copy.map;

for (const port of [ a2, b2, c2 ]) {
    assert.ok(port instanceof MessagePort, 'the copy contains a MessagePort');
}

assert.is(copy.list[3], a2, 'twice in an array');
assert.is(copy.map.get(b2), c2, 'as key and value of a Map');
assert.ok(copy.set.has(b2), 'in a Set');
assert.is(copy.list[1], copy.shared, 'other repeated objects stay the same object');
assert.is(copy.self, copy, 'cycles stay intact');
assert.eq([ ...copy.view ], [ 2, 3 ], 'the contents of the buffer');
assert.ok(buffer.detached, 'the buffer is detached');

for (const [ i, [ old, port ] ] of [ [ a, a2 ], [ b, b2 ], [ c, c2 ] ].entries()) {
    assert.isNot(port, old, 'a new object');
    assert.ok(isDetached(old), 'the old object no longer works');
    await assertConnected(port, channels[i].port1, `port ${i} is connected to its own channel`);
}

// The port can be the whole value, and a message that waits in it is not lost.
channels[3].port1.postMessage('before');

const d2 = structuredClone(d, { transfer: [ d ] });

assert.eq(await nextMessage(d2), 'before', 'a message from before the transfer');
await assertConnected(d2, channels[3].port1, 'the port is the value');

// Both ports of a channel, again and again.
let pair = [ channels[3].port1, d2 ];

for (let i = 0; i < 10; i++) {
    pair = structuredClone(pair, { transfer: pair });
}

await assertConnected(...pair, 'both ports of a channel');

for (const port of [ ...pair, ...channels.slice(0, 3).map(({ port1 }) => port1) ]) {
    port.close();
}

done();
