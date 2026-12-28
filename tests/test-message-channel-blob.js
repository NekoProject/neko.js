import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});
const blob = new Blob([ 'abc' ], { type: 'text/plain' });

port1.postMessage({ blob, again: blob, file: new File([ 'xyz' ], 'a.txt', { lastModified: 5 }) });

const data = await received;

assert.ok(data.blob instanceof Blob);
assert.is(data.blob, data.again);
assert.eq(data.blob.size, 3);
assert.eq(data.blob.type, 'text/plain');
assert.eq(await data.blob.text(), 'abc');
assert.ok(data.file instanceof File);
assert.eq(data.file.name, 'a.txt');
assert.eq(data.file.lastModified, 5);
assert.eq(await data.file.text(), 'xyz');

port1.close();
port2.close();
