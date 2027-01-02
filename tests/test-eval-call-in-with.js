import assert from 'neko:assert';

const run = body => new Function(body)();
const object = '{ z: 5, f() { return this.z; }, n: null }';

// A direct eval() in a `with` statement calls a method of the object with the object as `this`.
for (const call of [
    'f()',
    'f?.()',
    'f(...[ 1 ])',
    'f``',
    '(f)()',
    '"use strict"; f()',
    '(() => f())()',
    '(function () { return f(); })()',
    '(function () { "use strict"; return f(); })()',
    'eval("f()")',
    'eval("(() => f?.())()")',
]) {
    const source = `eval(${JSON.stringify(call)})`;

    for (const body of [
        `with (${object}) { return ${source}; }`,
        `with (${object}) { with ({}) { return ${source}; } }`,
        `with (${object}) { return (() => ${source})(); }`,
        `with (${object}) { return (function (a = 1) { return ${source}; })(); }`,
        `with (${object}) { return (function () { 'use strict'; return ${source}; })(); }`,
        `with (${object}) { return (class { static m() { return ${source}; } }).m(); }`,
    ]) {
        assert.eq(run(body), 5, body);
    }
}

assert.eq(run(`with (${object}) { return eval('with ({}) { f() }'); }`), 5);
assert.deepEqual(run(`with (${object}) { return eval('[ 1, n?.(), f?.(), 3 ]'); }`), [ 1, undefined, 5, 3 ]);

// Other functions are called without an object, as elsewhere.
const isGlobal = 'function f() { return this === globalThis; }';

for (const body of [
    `${isGlobal} with ({}) { return eval('f()'); }`,
    `${isGlobal} with ({ f: 1, [Symbol.unscopables]: { f: true } }) { return eval('f()'); }`,
    `with ({ f: 1 }) { return eval(${JSON.stringify(`(() => { ${isGlobal} return f(); })()`)}); }`,
    `with ({ f() { return this === globalThis; } }) { return eval('(0, f)()'); }`,
]) {
    assert.eq(run(body), true, body);
}

// Assignments in eval() still look up the variable after the value, as in Node.js.
assert.deepEqual(
    run('let x = 1; const o = { x: 2 }; with (o) { eval("x = (delete o.x, 3)"); } return [ x, o.x ];'),
    [ 3, undefined ]
);
