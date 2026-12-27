// terminate() stops a worker although a function catches the abort of the busy loop and
// makes a rejected promise of it: the code around that does not go on.
import assert from 'neko:assert';

for (const source of [
    'for (;;) { new Promise(() => { for (;;) {} }); }',
    'for (;;) { (async function* () { for (;;) {} })().next(); }',
    'new Promise(() => { for (;;) {} }); Atomics.store(ran, 0, 1);',
]) {
    const url = URL.createObjectURL(new Blob([ `onmessage = ({ data: ran }) => { postMessage('busy'); ${source} };` ]));
    const w = new Worker(url);
    const ran = new Int32Array(new SharedArrayBuffer(4));

    URL.revokeObjectURL(url);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage(ran);
    });
    w.terminate();
    assert.eq(Atomics.load(ran, 0), 0, source);
}
