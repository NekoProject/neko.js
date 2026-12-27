// close() called again while the first one is still running does not free the
// directory twice, and next() does not use it any more.
import assert from 'neko:assert';

const ROUNDS = neko.env.TJS_GC_STRESS ? 10 : 200;

for (let i = 0; i < ROUNDS; i++) {
    const dir = await neko.readDir(import.meta.dirname);
    const first = dir.close();

    assert.throws(() => dir.next(), TypeError, 'closed as soon as close() is called');
    await Promise.all([ first, dir.close(), dir[Symbol.asyncDispose]() ]);
}
