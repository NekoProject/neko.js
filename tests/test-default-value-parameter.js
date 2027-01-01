import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// The default values and the body of a function use the same parameters.
for (const [ parameter, argument ] of [
    [ 'x', 1 ],
    [ 'x = 1', undefined ],
    [ '{ x }', { x: 1 } ],
    [ '{ x = 1 }', {} ],
    [ '[ x ]', [ 1 ] ],
    [ '{ a: { x } }', { a: { x: 1 } } ],
]) {
    for (const [ rest, body, expected ] of [
        [ 'set = () => { x = 7; }', 'set(); return x;', 7 ],
        [ 'set = () => { x = 7; }', 'set(); return (() => x)();', 7 ],
        [ 'get = () => x', 'x = 7; return get();', 7 ],
        [ 'get = () => x', 'x++; return get();', 2 ],
        [ 'get = () => x', '(() => { x = 7; })(); return get();', 7 ],
        [ 'get = () => x', '[ x ] = [ 7 ]; return get();', 7 ],
        [ 'get = () => x', 'for (x of [ 6, 7 ]); return get();', 7 ],
        [ 'get = () => x', '{ let x = 7; x++; } return get();', 1 ],
        [ 'get = (y = () => x) => y()', 'x = 7; return get();', 7 ],
        [ 'get = class { static get() { return x; } }.get', 'x = 7; return get();', 7 ],
        // An assignment in the default value itself
        [ 'y = (x = 5)', 'return x;', 5 ],
        [ 'y = x++', 'return x;', 2 ],
        [ 'y = [ x ] = [ 5 ]', 'return x;', 5 ],
    ]) {
        const parameters = `${parameter}, ${rest}`;

        for (const make of [
            () => run(`function (${parameters}) { ${body} }`),
            () => run(`(${parameters}) => { ${body} }`),
            () => run(`(function* (${parameters}) { ${body} })`),
            () => run(`{ method(${parameters}) { ${body} } }`).method,
            () => run(`(() => { 'use strict'; return (${parameters}) => { ${body} }; })()`),
            () => run(`async (${parameters}) => { await 0; ${body} }`),
            () => run(`async function* (${parameters}) { await 0; ${body} }`),
        ]) {
            const f = make();
            const result = f(argument);
            const { value } = typeof result.next === 'function' ? await result.next() : { value: await result };

            assert.eq(value, expected, f.toString());
        }
    }
}

// A rest parameter
assert.eq(run('((get = () => x, ...x) => { x = 7; return get(); })()'), 7);
assert.eq(run('((get = () => x, ...[ x ]) => { x = 7; return get(); })()'), 7);

// Each call has its own parameters.
const getters = [];

(function count(n, get = () => n) {
    getters.push(get);
    if (n > 0) {
        count(n - 1);
    }
    n += 10;
})(2);
assert.deepEqual(getters.map(get => get()), [ 12, 11, 10 ]);

// The arguments object keeps the values that the function was called with.
assert.eq(run('(function (x, y = (x = 5)) { x = 6; return arguments[0]; })(1)'), 1);

// A default value still can't use a parameter that comes after it.
for (const expression of [ '((x = y, y = 1) => x)()', '((x = (() => y)(), y = 1) => x)()', '((x = x) => x)()' ]) {
    assert.throws(() => run(expression), ReferenceError, expression);
}

// QuickJS looks up names in another way if there are many variables.
const many = Array.from({ length: 40 }, (_, i) => `x${i}`);

assert.eq(run(`((${many}, get = () => x7) => { x7 = 5; return get(); })()`), 5);
assert.eq(run(`(({ ${many} }, get = () => x7) => { x7 = 5; return get(); })({})`), 5);
