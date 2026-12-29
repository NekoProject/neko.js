import assert from 'neko:assert';
import { win32 } from 'neko:path';

const cases = [
    // From the tests of Node.js for CVE-2025-27210.
    [ [ '\\server\\share', 'file.txt' ], '\\server\\share\\file.txt' ],
    [ [ '\\server\\share', 'folder', 'another.txt' ], '\\server\\share\\folder\\another.txt' ],
    [ [ '\\server\\share', 'COM1:' ], '\\server\\share\\COM1:' ],
    [ [ '\\server\\share', 'path', 'LPT1:' ], '\\server\\share\\path\\LPT1:' ],
    [ [ '\\fileserver\\public\\uploads', 'CON:..\\..\\..\\private\\db.conf' ],
        '\\fileserver\\public\\uploads\\CON:..\\..\\..\\private\\db.conf' ],

    // Nothing in a path with such a name is resolved, but its slashes are converted.
    [ [ 'C:/www/./', 'a', '..', 'com1:../../x' ], 'C:\\www\\.\\\\a\\..\\com1:..\\..\\x' ],

    // Without the colon, or in a longer name, it is an ordinary name.
    [ [ 'www', 'CON', '..', 'x' ], 'www\\x' ],
    [ [ 'www', 'COM10:..', '..', 'x' ], 'www\\x' ],
];

for (const [ args, expected ] of cases) {
    assert.eq(win32.join(...args), expected, `join(${args.map(arg => `'${arg}'`).join(', ')})`);
}
