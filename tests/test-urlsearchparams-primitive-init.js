import assert from 'neko:assert';

// A primitive is a query string once it is converted to one. Only undefined counts as absent.

for (const [ init, expected ] of [
    [ undefined, '' ],
    [ '', '' ],
    [ '?a=1&b', 'a=1&b=' ],
    [ null, 'null=' ],
    [ 123, '123=' ],
    [ true, 'true=' ],
    [ 10n, '10=' ],
]) {
    assert.eq(String(new URLSearchParams(init)), expected, String(init));
}

assert.eq(String(new URLSearchParams()), '');
assert.throws(() => new URLSearchParams(Symbol('a')), TypeError);
