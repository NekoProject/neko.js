// The child would get only what is before the null byte.
import assert from 'neko:assert';

const args = [ neko.exePath, 'eval', 'console.log(1)' ];

assert.throws(() => neko.spawn(`${neko.exePath}\0.png`), TypeError, 'program');
assert.throws(() => neko.spawn([ `${neko.exePath}\0.png`, ...args.slice(1) ]), TypeError, 'program in an array');
assert.throws(() => neko.spawn([ ...args, 'secret.key\0.png' ]), TypeError, 'argument');
assert.throws(() => neko.spawn(args, { cwd: `${neko.tmpDir}\0.png` }), TypeError, 'cwd');

if (neko.system.platform !== 'windows') {
    // If it were not refused, another program would run in the place of this one.
    assert.throws(() => neko.exec(`${neko.exePath}\0.png`), TypeError, 'program of exec()');
    assert.throws(() => neko.exec([ ...args, 'secret.key\0.png' ]), TypeError, 'argument of exec()');
}
