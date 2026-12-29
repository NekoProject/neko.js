import assert from 'neko:assert';

const cases = [
    // Only the parameters are given.
    [ ';charset=utf-8', 'text/plain;charset=utf-8' ],
    [ ' ;Charset=UTF-8;base64', 'text/plain;charset=UTF-8' ],
    [ ';x=y;charset=utf-8', 'text/plain;x=y;charset=utf-8' ],
    [ ';', 'text/plain' ],
    [ ';bad', 'text/plain' ],
];

// Without a valid type, the parameters don't count either.
for (const type of [ '', ' ', ';base64', 'bad', 'bad;charset=utf-8', 'base64', 'a/', '/b', 'a/b/c', 'a b/c', 'a/;x=y' ]) {
    cases.push([ type, 'text/plain;charset=US-ASCII' ]);
}

for (const [ type, expected ] of cases) {
    const response = await fetch(`data:${type},QUI=`);

    assert.eq(response.headers.get('content-type'), expected, `"${type}"`);
}
