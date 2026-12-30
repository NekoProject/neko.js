import assert from 'neko:assert';

import { makeStreams, useStreams } from './helpers/transfer-streams.js';

// Streams can be sent through a MessagePort. `ports` only has the ports that were listed.

const { port1, port2 } = new MessageChannel();
const other = new MessageChannel();
const received = [];
const { promise: gotAll, resolve } = Promise.withResolvers();

port2.onmessage = event => {
    if (received.push(event) === 2) {
        resolve();
    }
};

const { streams, written } = makeStreams('original');
const { readable, writable, transform } = streams;

port1.postMessage({ streams, port: other.port2 }, [ readable, transform, other.port2, writable ]);
assert.ok(readable.locked && writable.locked && transform.readable.locked, 'the originals are locked');

const second = ReadableStream.from([ 'x' ]);

port1.postMessage(second, { transfer: [ second ] });
await gotAll;

const [ { data, ports }, { data: copy, ports: noPorts } ] = received;

assert.eq(ports.length, 1);
assert.is(ports[0], data.port);
assert.eq(noPorts.length, 0);

assert.deepEqual(await useStreams(data.streams), {
    read: [ 'original 1', 'original 2' ],
    transformed: [ 'original got c', 'original got d' ]
});
assert.deepEqual(await written, [ 'a', 'b' ]);
assert.deepEqual(await Array.fromAsync(copy), [ 'x' ]);

port1.close();
other.port1.close();
