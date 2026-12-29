// `\\.\` and `\\?\` are roots by themselves. What follows is not the share of a server.

import assert from 'neko:assert';
import { win32 } from 'neko:path';

for (const root of [ '\\\\.\\', '\\\\?\\' ]) {
    for (const [ path, expected ] of [
        [ 'PHYSICALDRIVE0', 'PHYSICALDRIVE0' ],
        [ 'C:', 'C:' ],
        [ 'C:/dir/../file', 'C:\\file' ],
        [ 'pipe\\a\\..\\b', 'pipe\\b' ],
        [ 'a/../b', 'b' ],
        [ 'a/../../../b', 'b' ],
    ]) {
        assert.eq(win32.normalize(root + path), root + expected, `normalize('${root}${path}')`);
        assert.eq(win32.resolve(root + path), root + expected, `resolve('${root}${path}')`);
        assert.eq(win32.resolve('C:\\dir', root + path), root + expected, `resolve('C:\\dir', '${root}${path}')`);
        assert.eq(win32.toNamespacedPath(root + path), root + expected, `toNamespacedPath('${root}${path}')`);
    }

    assert.eq(win32.normalize(`${root}foo\\`), `${root}foo\\`);
    assert.eq(win32.resolve(`${root}foo\\`), `${root}foo`);
    assert.eq(win32.resolve(`${root}C:\\dir`, '..', 'file'), `${root}C:\\file`);
}

// The share of a server is still part of the root.
assert.eq(win32.normalize('//server/share'), '\\\\server\\share\\');
assert.eq(win32.normalize('//server/share/../x'), '\\\\server\\share\\x');
assert.eq(win32.resolve('//server/share'), '\\\\server\\share\\');
assert.eq(win32.resolve('//server/share', '..', 'x'), '\\\\server\\share\\x');
assert.eq(win32.toNamespacedPath('//server/share/x'), '\\\\?\\UNC\\server\\share\\x');
