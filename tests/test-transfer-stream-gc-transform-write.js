import assert from 'neko:assert';

// A program may use only one side of a transferred TransformStream. The other one is collected,
// which must not end this one.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const seen = [];
const flushed = Promise.withResolvers();
const original = new TransformStream({
    transform(chunk) {
        seen.push(chunk);
    },
    flush: flushed.resolve
});
const writer = structuredClone(original, { transfer: [ original ] }).writable.getWriter();

for (let i = 0; i < 4; i++) {
    await writer.write(i);
    neko.engine.gc.run();
    await sleep(5);
}

await writer.close();
await flushed.promise;

assert.deepEqual(seen, [ 0, 1, 2, 3 ]);
