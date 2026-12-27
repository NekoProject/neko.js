// close() waits for the next() in flight, which still uses the directory.
import assert from 'neko:assert';

const ROUNDS = neko.env.TJS_GC_STRESS ? 10 : 200;

for (let i = 0; i < ROUNDS; i++) {
    const dir = await neko.readDir(import.meta.dirname);
    const order = [];
    const next = dir.next().finally(() => order.push('next'));
    const closing = dir.close();
    const closed = closing.finally(() => order.push('close'));

    assert.is(dir.close(), closing, 'close() again while the first one waits');
    assert.ok((await next).value.name, 'the entry arrives');
    await closed;
    assert.eq(order.join(), 'next,close');
    assert.throws(() => dir.next(), TypeError, 'closed');
}
