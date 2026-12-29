import assert from 'neko:assert';
import { win32 } from 'neko:path';

// From the tests of Node.js for CVE-2025-23084.
const cases = [
    [ [ '.', 'C:/Users/victim/secret.txt' ], '.\\C:\\Users\\victim\\secret.txt' ],
    [ [ './upload', '/../C:/Windows' ], '.\\C:\\Windows' ],
    [ [ 'upload', '../', 'C:foo' ], '.\\C:foo' ],
    [ [ 'test/..', '??/D:/Test' ], '.\\??\\D:\\Test' ],
    [ [ 'test', '..', 'D:' ], '.\\D:' ],
    [ [ 'test', '..', 'D:\\' ], '.\\D:\\' ],
    [ [ 'test', '..', 'D:foo' ], '.\\D:foo' ],

    // The first argument names the drive.
    [ [ 'c:' ], 'c:.' ],
    [ [ 'c:.', 'file' ], 'c:file' ],
    [ [ 'c:', 'file' ], 'c:\\file' ],
    [ [ 'c:\\www', '..', 'file' ], 'c:\\file' ],
];

for (const [ args, expected ] of cases) {
    assert.eq(win32.join(...args), expected, `join(${args.map(arg => `'${arg}'`).join(', ')})`);
}
