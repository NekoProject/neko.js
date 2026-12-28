import assert from 'neko:assert';

// A Blob next to something that can't be copied: nothing is transferred.

const buffer = new ArrayBuffer(8);
const value = [ new Blob([ 'abc' ]), new File([ 'abc' ], 'a'), buffer, () => {} ];

try {
    structuredClone(value, { transfer: [ buffer ] });
    assert.fail('did not throw');
} catch (error) {
    assert.eq(error.name, 'DataCloneError');
}

assert.eq(buffer.byteLength, 8);

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});

assert.throws(() => port1.postMessage(value, [ buffer ]), Error);
assert.eq(buffer.byteLength, 8);

port1.postMessage([ value[0], buffer ], [ buffer ]);
assert.eq(buffer.byteLength, 0);

const [ blob, copy ] = await received;

assert.eq(await blob.text(), 'abc');
assert.eq(copy.byteLength, 8);
port1.close();
port2.close();
