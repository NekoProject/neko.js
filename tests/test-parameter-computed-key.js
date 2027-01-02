import assert from 'neko:assert';

const run = code => new Function(code)();

// A computed property name in a parameter runs before the body, so it doesn't see the variables of the body.
for (const [ parameters, args ] of [
    [ '{ [x]: a }', '{ k: 5 }' ],
    [ '{ [(() => x)()]: a }', '{ k: 5 }' ],
    [ '{ [eval("x")]: a }', '{ k: 5 }' ],
    [ '{ b, [x]: a, ...c }', '{ b: 1, k: 5 }' ],
    [ '{ b: { [x]: a } }', '{ b: { k: 5 } }' ],
    [ '{ [x]: { a } }', '{ k: { a: 5 } }' ],
    [ '{ [x]: [ a ] }', '{ k: [ 5 ] }' ],
    [ '[ { [x]: a } ]', '[ { k: 5 } ]' ],
    [ 'b, { [x]: a }', '1, { k: 5 }' ],
    [ '...[ { [x]: a } ]', '{ k: 5 }' ],
    [ '{ [x]: a }, b = 1', '{ k: 5 }' ],
]) {
    for (const body of [
        '',
        'var x;',
        'var x = 1;',
        'let x = 1;',
        'function x() {}',
        'for (var x of [ 1 ]);',
        'if (0) { var x; }',
        'eval("var x = 1");',
        'var a;',
    ]) {
        for (const expression of [
            `(function (${parameters}) { ${body} return a; })(${args})`,
            `((${parameters}) => { ${body} return a; })(${args})`,
            `(function* (${parameters}) { ${body} yield a; })(${args}).next().value`,
            `({ method(${parameters}) { ${body} return a; } }).method(${args})`,
            `new (class { constructor(${parameters}) { ${body} this.a = a; } })(${args}).a`,
        ]) {
            assert.eq(run(`var x = 'k'; return ${expression};`), 5, expression);
        }

        const f = run(`var x = 'k'; return async (${parameters}) => { await 0; ${body} return a; };`);

        assert.eq(await f(...run(`return [ ${args} ];`)), 5, f.toString());
    }
}

// It can use the parameters before it, but not those after it.
assert.eq(run('return ((x, { [x]: a }) => a)("k", { k: 5 });'), 5);
assert.eq(run('return (({ x, [x]: a }) => a)({ x: "k", k: 5 });'), 5);

for (const expression of [
    '(({ [x]: a }, x) => a)({ k: 5 }, "k")',
    '(({ [x]: a, x }) => a)({ x: "k", k: 5 })',
    '(({ [x]: x }) => x)({ k: 5 })',
    '(({ [(() => x)()]: a }, x) => a)({ k: 5 }, "k")',
]) {
    assert.throws(() => run(`var x = 'k'; return ${expression};`), ReferenceError, expression);
}

// A function in the name uses the same parameters as the body, unless the body declares them again.
for (const [ body, expected ] of [ [ 'x = 7;', 7 ], [ 'var x = 7;', 1 ], [ 'eval("x = 7");', 7 ], [ 'eval("var x = 7");', 1 ] ]) {
    const code = `var get; (({ [(get = () => x, 'k')]: a }, x) => { ${body} })({}, 1); return get();`;
    const withoutAssignment = `
        var getters = [];
        (({ [getters.push(() => x)]: a }, x) => { ${body} })({}, 1);
        return getters[0]();
    `;

    assert.eq(run(code), expected, code);
    assert.eq(run(withoutAssignment), expected, withoutAssignment);
}

// `arguments` is the object in the name, also if the body declares a variable called like that.
assert.eq(run('return (function ({ [typeof arguments]: a }) { var arguments = 1; return a; })({ object: 5 });'), 5);
assert.eq(run('return (function ({ [typeof arguments]: a }) { function arguments() {} return a; })({ object: 5 });'), 5);
