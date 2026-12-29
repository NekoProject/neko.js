import assert from 'neko:assert';
import { win32 } from 'neko:path';

// From the tests of Node.js for CVE-2025-23084.
const cases = [
    [ './C:/Users/victim/secret.txt', '.\\C:\\Users\\victim\\secret.txt' ],
    [ 'test/../C:/Windows', '.\\C:\\Windows' ],
    [ 'test/../C:Windows', '.\\C:Windows' ],
    [ './upload/../C:/Windows', '.\\C:\\Windows' ],
    [ './upload/../C:x', '.\\C:x' ],
    [ 'test/../??/D:/Test', '.\\??\\D:\\Test' ],
    [ 'test/C:/../../F:', '.\\F:' ],
    [ 'test/C:foo/../../F:', '.\\F:' ],
    [ 'test/C:/../../F:\\', '.\\F:\\' ],
    [ 'test/C:foo/../../F:\\', '.\\F:\\' ],
    [ 'test/C:/../../F:x', '.\\F:x' ],
    [ 'test/C:foo/../../F:x', '.\\F:x' ],
    [ '/test/../??/D:/Test', '\\??\\D:\\Test' ],
    [ '/test/../?/D:/Test', '\\?\\D:\\Test' ],
    [ '//test/../??/D:/Test', '\\\\test\\..\\??\\D:\\Test' ],
    [ '//test/../?/D:/Test', '\\\\test\\..\\?\\D:\\Test' ],
    [ '\\\\?\\test/../?/D:/Test', '\\\\?\\test\\?\\D:\\Test' ],
    [ '\\\\?\\test/../../?/D:/Test', '\\\\?\\test\\?\\D:\\Test' ],
    [ '\\\\.\\test/../?/D:/Test', '\\\\.\\test\\?\\D:\\Test' ],
    [ '\\\\.\\test/../../?/D:/Test', '\\\\.\\test\\?\\D:\\Test' ],
    [ '//server/share/dir/../../../?/D:/file', '\\\\server\\share\\?\\D:\\file' ],
    [ '//server/goodshare/../badshare/file', '\\\\server\\goodshare\\badshare\\file' ],

    // Any colon before a separator counts, not only the first colon.
    [ 'dir/file:stream/x:/y', '.\\dir\\file:stream\\x:\\y' ],

    // Paths that name a drive themselves, or have a colon elsewhere, stay as they were.
    [ 'C:/Windows/../Users', 'C:\\Users' ],
    [ 'C:..\\abc', 'C:..\\abc' ],
    [ 'C:', 'C:.' ],
    [ 'file:stream', 'file:stream' ],
    [ './dir/file:stream', 'dir\\file:stream' ],
];

for (const [ path, expected ] of cases) {
    const result = win32.normalize(path);

    assert.eq(result, expected, `normalize('${path}')`);
    assert.eq(win32.normalize(result), result, `normalize('${path}') does not change when repeated`);
}

const root = 'D:\\www';

for (const name of [ './C:/secret.txt', './a/../C:/secret.txt', './C:secret.txt', './D:/secret.txt' ]) {
    const file = win32.resolve(root, win32.normalize(name));

    assert.ok(file.startsWith(`${root}\\`), `'${name}' stays in the root: ${file}`);
}
