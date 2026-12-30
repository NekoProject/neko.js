import assert from 'neko:assert';

// A program may use only one side of a transferred TransformStream. The other one is collected,
// which must not end this one.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let controller;
const original = new TransformStream({
    start(c) {
        controller = c;
    }
});
const { readable } = structuredClone(original, { transfer: [ original ] });
const read = Array.fromAsync(readable);

for (let i = 0; i < 4; i++) {
    neko.engine.gc.run();
    await sleep(5);
    controller.enqueue(i);
}

controller.terminate();

assert.deepEqual(await read, [ 0, 1, 2, 3 ]);
