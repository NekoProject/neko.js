import assert from 'neko:assert';

// A NUL is a character like any other for the URL parser. It doesn't end the string.

const href = 'https://example.org/a%00b?q=1';

assert.eq(new URL('https://example.org/a\0b?q=1').href, href);
assert.eq(new URL('/a\0b?q=1', 'https://example.org/x').href, href, 'relative URL');
assert.eq(new URL('b', 'https://example.org/x\0y/z').href, 'https://example.org/x%00y/b', 'base URL');
assert.eq(URL.parse('https://example.org/a\0b?q=1').href, href, 'URL.parse()');
assert.eq(URL.parse('b', 'https://example.org/x\0y/z').href, 'https://example.org/x%00y/b', 'URL.parse() with a base');

for (const [ property, value, serialized ] of [
    [ 'href', 'https://example.org/a\0b?q=1', href ],
    [ 'username', 'a\0b', 'https://a%00b@example.org/' ],
    [ 'password', 'a\0b', 'https://:a%00b@example.org/' ],
    [ 'pathname', '/a\0b', 'https://example.org/a%00b' ],
    [ 'search', '?a\0b', 'https://example.org/?a%00b' ],
    [ 'hash', '#a\0b', 'https://example.org/#a%00b' ],

    // These can't hold a NUL, so the URL stays as it is.
    [ 'protocol', 'http\0s', 'https://example.org/' ],
    [ 'host', 'example\0.com', 'https://example.org/' ],
    [ 'hostname', 'example\0.com', 'https://example.org/' ],
]) {
    const url = new URL('https://example.org/');

    url[property] = value;
    assert.eq(url.href, serialized, property);
}

// What comes after the NUL counts as well when the URL is not valid.
const invalid = 'https://example.org\0.example.com/';

assert.throws(() => new URL(invalid), TypeError);
assert.throws(() => new URL('/', invalid), TypeError);
assert.throws(() => {
    new URL('https://example.org/').href = invalid;
}, TypeError);
assert.eq(URL.parse(invalid), null);
assert.eq(URL.canParse(invalid), false);
assert.eq(URL.canParse('/', invalid), false, 'URL.canParse() with a base');
assert.eq(URL.canParse('https://example.org/a\0b'), true);
