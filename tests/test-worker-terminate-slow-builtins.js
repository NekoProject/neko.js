// terminate() stops a worker that repeats something slow after the current repetition,
// instead of after thousands of them.
import assert from 'neko:assert';

for (const [ setup, slow ] of [
    [ 'const bytes = new Uint8Array(16 << 20);', 'bytes.fill(1);' ],
    [ 'const array = new Array(1e5).fill(1);', '[ ...array ];' ],
]) {
    const url = URL.createObjectURL(new Blob([ `onmessage = ({ data: count }) => {
        ${setup}
        postMessage('busy');
        for (;;) { ${slow} Atomics.add(count, 0, 1); }
    };` ]));
    const w = new Worker(url);
    const count = new Int32Array(new SharedArrayBuffer(4));

    URL.revokeObjectURL(url);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage(count);
    });

    const before = Atomics.load(count, 0);

    w.terminate();

    const repetitions = Atomics.load(count, 0) - before;

    // More than one or two if this thread has to wait for a CPU before it gets to terminate().
    assert.ok(repetitions < 200, `${slow} ran ${repetitions} more times`);
}
