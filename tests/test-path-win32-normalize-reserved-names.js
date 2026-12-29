import assert from 'neko:assert';
import { win32 } from 'neko:path';

// From the tests of Node.js for CVE-2025-27210.
const cases = [
    [ 'COM1:..\\..\\x', '.\\COM1:..\\..\\x' ],

    [ '\\\\server\\share\\COM1:', '\\\\server\\share\\COM1:' ],
    [ '\\\\server\\share\\PRN:', '\\\\server\\share\\PRN:' ],
    [ '\\\\server\\share\\AUX:', '\\\\server\\share\\AUX:' ],
    [ '\\\\server\\share\\LPT1:', '\\\\server\\share\\LPT1:' ],
    [ '\\\\server\\share\\COM1:\\foo\\bar', '\\\\server\\share\\COM1:\\foo\\bar' ],
    [ '\\\\server\\share\\path\\COM1:', '\\\\server\\share\\path\\COM1:' ],
    [ '\\\\server\\share\\COM1:..\\..\\..\\..\\Windows', '\\\\server\\share\\Windows' ],
    [ '\\\\server\\share\\path\\to\\LPT9:..\\..\\..\\..\\..\\..\\..\\..\\..\\file.txt',
        '\\\\server\\share\\file.txt' ],

    [ 'CON', 'CON' ],
    [ 'con', 'con' ],
    [ 'CON:', '.\\CON:.' ],
    [ 'con:', '.\\con:.' ],
    [ 'CON:.', '.\\CON:.' ],
    [ 'coN:', '.\\coN:.' ],
    [ 'LPT9.foo', 'LPT9.foo' ],
    [ 'COM9:', '.\\COM9:.' ],
    [ 'COM9.', '.\\COM9.' ],
    [ 'C:COM9', 'C:COM9' ],
    [ 'C:\\COM9', 'C:\\COM9' ],
    [ 'CON:./foo', '.\\CON:foo' ],
    [ 'CON:/foo', '.\\CON:foo' ],
    [ 'CON:../foo', '.\\CON:..\\foo' ],
    [ 'CON:/../foo', '.\\CON:..\\foo' ],
    [ 'CON:./././foo', '.\\CON:foo' ],
    [ 'CON:..', '.\\CON:..' ],
    [ 'CON:..\\', '.\\CON:..\\' ],
    [ 'CON:..\\..', '.\\CON:..\\..' ],
    [ 'CON:..\\..\\', '.\\CON:..\\..\\' ],
    [ 'CON:..\\..\\foo', '.\\CON:..\\..\\foo' ],
    [ 'CON:..\\..\\foo\\', '.\\CON:..\\..\\foo\\' ],
    [ 'CON:..\\..\\foo\\bar', '.\\CON:..\\..\\foo\\bar' ],
    [ 'CON:..\\..\\foo\\bar\\', '.\\CON:..\\..\\foo\\bar\\' ],
    [ 'CON:foo/../bar', '.\\CON:bar' ],
    [ 'COM1:a:b:c', '.\\COM1:a:b:c' ],
    [ 'COM1:a:b:c/', '.\\COM1:a:b:c\\' ],
    [ 'c:lpt1', 'c:lpt1' ],
    [ 'c:\\lpt1', 'c:\\lpt1' ],
    [ 'c:COM1:', 'c:COM1:' ],

    [ 'CON:.\\..\\..\\foo', '.\\CON:..\\..\\foo' ],
    [ 'PRN:.\\..\\bar', '.\\PRN:..\\bar' ],
    [ 'AUX:/../../baz', '.\\AUX:..\\..\\baz' ],

    [ 'COM1:', '.\\COM1:.' ],
    [ 'COM¹:', '.\\COM¹:.' ],
    [ 'COM²:', '.\\COM²:.' ],
    [ 'COM³:', '.\\COM³:.' ],
    [ 'COM1:.\\..\\..\\foo', '.\\COM1:..\\..\\foo' ],
    [ 'COM¹:.\\..\\..\\foo', '.\\COM¹:..\\..\\foo' ],
    [ 'LPT1:', '.\\LPT1:.' ],
    [ 'LPT¹:', '.\\LPT¹:.' ],
    [ 'LPT²:', '.\\LPT²:.' ],
    [ 'LPT³:', '.\\LPT³:.' ],
    [ 'LPT9:', '.\\LPT9:.' ],
    [ 'LPT1:.\\..\\..\\foo', '.\\LPT1:..\\..\\foo' ],
    [ 'LPT¹:.\\..\\..\\foo', '.\\LPT¹:..\\..\\foo' ],
    [ 'LpT5:/another/path', '.\\LpT5:another\\path' ],

    [ 'C:\\foo', 'C:\\foo' ],
    [ 'D:bar', 'D:bar' ],

    // Names that only start with a reserved one.
    [ 'CON.TXT', 'CON.TXT' ],
    [ 'COM10:', '.\\COM10:' ],
    [ 'LPT10:', '.\\LPT10:' ],
    [ 'CONNINGTOWER:', '.\\CONNINGTOWER:' ],
    [ 'AUXILIARYDEVICE:', '.\\AUXILIARYDEVICE:' ],
    [ 'NULLED:', '.\\NULLED:' ],
    [ 'PRNINTER:', '.\\PRNINTER:' ],

    [ 'CON:\\..\\..\\windows\\system32', '.\\CON:..\\..\\windows\\system32' ],
    [ 'PRN:.././../etc/passwd', '.\\PRN:..\\..\\etc\\passwd' ],
    [ 'CON:\\', '.\\CON:.\\' ],
    [ 'COM1:\\foo\\bar\\', '.\\COM1:foo\\bar\\' ],
    [ '\\\\?\\COM1:.\\..\\..\\foo2.js', '\\\\?\\COM1:\\foo2.js' ],

    [ 'C:\\CON', 'C:\\CON' ],
    [ 'C:\\path\\to\\COM1:', 'C:\\path\\to\\COM1:' ],

    [ 'CON::', '.\\CON::' ],
    [ 'COM1:::foo', '.\\COM1:::foo' ],
    [ 'AUX:/foo\\bar/baz', '.\\AUX:foo\\bar\\baz' ],
];

for (const [ path, expected ] of cases) {
    assert.eq(win32.normalize(path), expected, `normalize('${path}')`);
}
