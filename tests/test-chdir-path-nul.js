import assert from 'neko:assert';

const cwd = neko.cwd;

assert.throws(() => neko.chdir(`${neko.tmpDir}\0.png`), TypeError);
assert.eq(neko.cwd, cwd);
