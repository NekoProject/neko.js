import assert from 'neko:assert';

// The original stream only produces what the reader of the copy asks for.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let pulled = 0;
const source = new ReadableStream({
    pull(controller) {
        controller.enqueue(++pulled);
    }
});
const reader = structuredClone(source, { transfer: [ source ] }).getReader();

await sleep(50);
assert.ok(pulled <= 2, `${pulled} chunks before the first read`);

for (let i = 1; i <= 3; i++) {
    assert.deepEqual(await reader.read(), { value: i, done: false });
}

await sleep(50);
assert.ok(pulled <= 5, `${pulled} chunks after three reads`);
await reader.cancel();

// The same for a slow sink: write() waits for it.
const { promise: slow, resolve: goOn } = Promise.withResolvers();
const sink = new WritableStream({ write: () => slow });
const writer = structuredClone(sink, { transfer: [ sink ] }).getWriter();
let written = 0;

for (let i = 0; i < 10; i++) {
    writer.write(i).then(() => written++);
}

await sleep(50);
assert.ok(written <= 2, `${written} chunks accepted`);
goOn();
await writer.close();
assert.eq(written, 10);
