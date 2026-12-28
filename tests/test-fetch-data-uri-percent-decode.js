import assert from 'neko:assert';

// Percent-encoded data stands for bytes, which don't have to be UTF-8.

const cases = [
    [ '%FF%00', [ 0xff, 0x00 ] ],
    [ 'a%ffb%C3%a9c', [ 0x61, 0xff, 0x62, 0xc3, 0xa9, 0x63 ] ],
    [ 'é', [ 0xc3, 0xa9 ] ],
    // Anything but two hexadecimal digits is not an escape.
    [ '%', [ 0x25 ] ],
    [ '%4', [ 0x25, 0x34 ] ],
    [ '%zz%41', [ 0x25, 0x7a, 0x7a, 0x41 ] ],
    [ '%%41', [ 0x25, 0x41 ] ],
    [ '%4%41', [ 0x25, 0x34, 0x41 ] ],
    // What an escape decodes to is not decoded again.
    [ '%2541%23%2C', [ 0x25, 0x34, 0x31, 0x23, 0x2c ] ],
];

for (const [ data, expected ] of cases) {
    const response = await fetch(`data:application/octet-stream,${data}`);

    assert.deepEqual([ ...await response.bytes() ], expected, data);
}
