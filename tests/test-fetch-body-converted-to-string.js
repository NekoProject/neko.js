import assert from 'neko:assert';

// A body that is none of the types the standard names is converted to a string.

const cases = [
    [ 5, '5' ],
    [ true, 'true' ],
    [ [ 1, 2 ], '1,2' ],
    [ { toString: () => 'object' }, 'object' ],
];

for (const [ body, expected ] of cases) {
    for (const target of [ new Response(body), new Request('http://localhost/', { method: 'POST', body }) ]) {
        const name = `${target.constructor.name}: ${expected}`;

        assert.eq(target.headers.get('content-type'), 'text/plain;charset=UTF-8', `${name}: Content-Type`);
        assert.eq(await target.text(), expected, name);
    }
}

assert.throws(() => new Response(Symbol('x')), TypeError, 'a symbol has no string');
