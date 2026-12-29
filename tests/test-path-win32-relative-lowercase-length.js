// Case is ignored, but `İ` is one character longer in lower case.

import assert from 'neko:assert';
import { win32 } from 'neko:path';

// From the tests of Node.js.
const cases = [
    [ 'c:\\a\\İ', 'c:\\a\\İ\\test.txt', 'test.txt' ],
    [ 'c:\\İ\\a\\İ', 'c:\\İ\\b\\İ\\test.txt', '..\\..\\b\\İ\\test.txt' ],
    [ 'c:\\İ\\a\\i̇', 'c:\\İ\\b\\İ\\test.txt', '..\\..\\b\\İ\\test.txt' ],
    [ 'c:\\i̇\\a\\İ', 'c:\\İ\\b\\İ\\test.txt', '..\\..\\b\\İ\\test.txt' ],
    [ 'c:\\ß\\a\\ß', 'c:\\ß\\b\\ß\\test.txt', '..\\..\\b\\ß\\test.txt' ],
];

for (const [ from, to, expected ] of cases) {
    assert.eq(win32.relative(from, to), expected, `relative('${from}', '${to}')`);
}
