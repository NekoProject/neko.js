import assert from 'neko:assert';

const url = URL.createObjectURL(new Blob([ `
    throw new Error('outer', { cause: new TypeError('middle', { cause: 'inner' }) });
` ]));
const worker = new Worker(url);
const { error } = await new Promise(resolve => {
    worker.onerror = resolve;
});

worker.terminate();
URL.revokeObjectURL(url);

assert.eq(error.message, 'outer');
assert.eq(`${error.cause}`, 'TypeError: middle');
assert.ok(error.cause.stack.includes('blob:'), 'the stack of the worker');
assert.eq(error.cause.cause.message, 'inner');
