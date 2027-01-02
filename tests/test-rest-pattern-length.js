import assert from 'neko:assert';

// A rest parameter doesn't count in the length of a function, also if it is destructured.
for (const [ parameters, length ] of [
    [ '...x', 0 ],
    [ '...[]', 0 ],
    [ '...[ x ]', 0 ],
    [ '...[ x, y ]', 0 ],
    [ '...[ x = 1 ]', 0 ],
    [ '...[ ...x ]', 0 ],
    [ '...{ x }', 0 ],
    [ '...{ length }', 0 ],
    [ '...{ ["x"]: x }', 0 ],
    [ 'a, ...[ x ]', 1 ],
    [ 'a, ...{ x }', 1 ],
    [ '{ a }, ...[ x ]', 1 ],
    [ '[ a ], b, ...[ x ]', 2 ],
    [ 'a = 1, ...[ x ]', 0 ],
    [ 'a, b = 1, ...[ x ]', 1 ],
    [ 'a, { b } = {}, ...[ x ]', 1 ],
]) {
    for (const code of [
        `(function (${parameters}) {})`,
        `((${parameters}) => {})`,
        `(async (${parameters}) => {})`,
        `(function* (${parameters}) {})`,
        `({ method(${parameters}) {} }).method`,
        `(class { constructor(${parameters}) {} })`,
        `(class { static async *method(${parameters}) {} }).method`,
        `new Function(${JSON.stringify(parameters)}, '')`,
    ]) {
        assert.eq(new Function(`return ${code};`)().length, length, code);
    }
}

// The values that the parameters get don't depend on it.
const rest = (a, ...[ b, c = 3, ...d ]) => [ a, b, c, d ];

assert.deepEqual(rest(), [ undefined, undefined, 3, [] ]);
assert.deepEqual(rest(1, 2, undefined, 4, 5), [ 1, 2, 3, [ 4, 5 ] ]);
