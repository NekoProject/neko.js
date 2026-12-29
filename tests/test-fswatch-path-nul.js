import assert from 'neko:assert';

assert.throws(() => neko.watch(`${neko.tmpDir}\0.png`, () => {}), TypeError);
