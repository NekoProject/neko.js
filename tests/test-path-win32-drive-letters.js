import assert from 'neko:assert';
import { win32 } from 'neko:path';

for (const letter of [ 'A', 'Z', 'a', 'z' ]) {
    assert.ok(win32.isAbsolute(`${letter}:/x`), `${letter}: is a drive`);
    assert.eq(win32.parse(`${letter}:/x`).root, `${letter}:/`);
    assert.eq(win32.normalize(`./${letter}:/x`), `.\\${letter}:\\x`);
}

// The characters next to the letters in ASCII.
for (const char of [ '@', '[', '_', '`', '{' ]) {
    assert.ok(!win32.isAbsolute(`${char}:/x`), `${char}: is not a drive`);
    assert.eq(win32.parse(`${char}:/x`).root, '');
    assert.eq(win32.resolve('C:\\', `${char}:/x`), `C:\\${char}:\\x`);
}
