import assert from 'neko:assert';

// The fragment of a data: URL is not part of its data.

const cases = [
    [ 'data:,hello#x', 'hello' ],
    [ 'data:,a#b#c', 'a' ],
    [ 'data:,a?b#c', 'a?b' ],
    [ 'data:,#x', '' ],
    [ 'data:,a%23b', 'a#b' ],
    [ 'data:;base64,aGVsbG8=#x', 'hello' ],
];

for (const [ url, expected ] of cases) {
    assert.eq(await (await fetch(url)).text(), expected, url);
}

// The comma has to come before it.
assert.ok(await fetch('data:text/plain#,x').catch(e => e) instanceof TypeError, 'comma in the fragment');
