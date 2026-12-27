import assert from 'neko:assert';

// Request converts the method to a string, and only undefined stands for the
// default.

const cases = [
    [ undefined, 'GET' ],
    [ null, 'null' ],
    [ 5, '5' ],
    [ [ 'post' ], 'POST' ],
    [ { toString: () => 'REPORT' }, 'REPORT' ],
];

for (const [ method, expected ] of cases) {
    assert.eq(new Request('http://localhost/', { method }).method, expected, String(expected));
}

const original = new Request('http://localhost/', { method: 'REPORT' });

assert.eq(new Request(original).method, 'REPORT', 'taken from a Request');
assert.eq(new Request(original, { method: undefined }).method, 'REPORT', 'undefined does not replace it');
assert.eq(new Request(original, { method: 'put' }).method, 'PUT', 'replaced');
assert.eq(original.clone().method, 'REPORT', 'clone()');
