import assert from 'neko:assert';

// Whitespace around a value is removed, whitespace inside it is not, and neither takes long.

for (const [ value, expected ] of [
    [ ' \t v \r\n', 'v' ],
    [ 'a \t b', 'a \t b' ],
    [ ' \t\r\n', '' ],
    [ '\u00a0v\f', '\u00a0v\f' ],
    [ 1, '1' ],
]) {
    assert.eq(new Headers({ a: value }).get('a'), expected, JSON.stringify(value));
}

const spaces = ' '.repeat(30000);
const start = performance.now();

for (const [ value, expected ] of [
    [ `a${spaces}b`, `a${spaces}b` ],
    [ `${spaces}a`, 'a' ],
    [ `a${spaces}`, 'a' ],
    [ spaces, '' ],
]) {
    assert.ok(new Headers({ a: value }).get('a') === expected, `${value.length} characters`);
}

const elapsed = performance.now() - start;

assert.ok(elapsed < 2000, `took ${elapsed} ms`);
