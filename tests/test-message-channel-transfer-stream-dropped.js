import assert from 'neko:assert';

// The other port is closed, so nobody gets the streams. As in Node.js, they stay as they are.

const { port1, port2 } = new MessageChannel();
const closed = new Promise(resolve => port1.addEventListener('close', resolve));

port2.close();
await closed;

const called = [];
const source = new ReadableStream({
    cancel() {
        called.push('cancel');
    }
});
const sink = new WritableStream({
    abort() {
        called.push('abort');
    }
});

port1.postMessage([ source, sink ], [ source, sink ]);
await new Promise(resolve => setTimeout(resolve, 50));

assert.ok(source.locked && sink.locked, 'the originals are locked');
assert.deepEqual(called, []);
