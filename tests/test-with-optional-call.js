import assert from 'neko:assert';

const run = body => new Function(body)();
const object = '{ z: 5, f() { return this.z; }, g: () => 1, n: null, u: undefined }';

// `f?.()` in a `with` statement leaves as many values on the stack as it should, whatever surrounds it.
for (const [ call, expected ] of [
    [ 'f?.()', 5 ],
    [ 'f?.(...[ 1 ])', 5 ],
    [ '(f)?.()', 5 ],
    [ 'g?.()', 1 ],
    [ 'n?.()', undefined ],
    [ 'n?.(...[ 1 ])', undefined ],
    [ 'u?.()', undefined ],
    [ 'n?.().x.y()', undefined ],
    [ 'n?.()?.()', undefined ],
    [ 'n?.(missing())', undefined ],
    [ 'n?.() ?? f?.()', 5 ],
    [ 'eval?.("5")', 5 ],
]) {
    for (const wrap of [
        code => `with (${object}) { ${code} }`,
        code => `with (${object}) { with ({}) { ${code} } }`,
        code => `with (${object}) { return (() => { ${code} })(); }`,
        code => `with (${object}) { return (function () { ${code} })(); }`,
    ]) {
        for (const [ code, value ] of [
            [ `${call}; return 2;`, 2 ],
            [ `return ${call};`, expected ],
            [ `const r = ${call}; return r;`, expected ],
            [ `return [ 1, ${call}, 3 ];`, [ 1, expected, 3 ] ],
            [ `for (const i of [ 1, 2 ]) { ${call}; if (i === 2) return i; }`, 2 ],
            [ `try { ${call}; } finally { ${call}; } return 4;`, 4 ],
        ]) {
            const body = wrap(code);

            assert.deepEqual(run(body), value, body);
        }
    }
}

// The name can also be a variable outside of the statement.
for (const declare of [ 'var f = function () { return this === globalThis; };', 'const f = () => true;' ]) {
    assert.deepEqual(run(`${declare} with ({}) { return [ 1, f?.(), 3 ]; }`), [ 1, true, 3 ], declare);
}

assert.deepEqual(run('let f; with ({}) { return [ 1, f?.(), 3 ]; }'), [ 1, undefined, 3 ]);
assert.throws(() => run('with ({}) { missing?.(); }'), ReferenceError);
assert.throws(() => run('with ({ f: 1 }) { f?.(); }'), TypeError);

// In a script, such as the code of an indirect eval().
assert.eq((0, eval)('with ({ f: () => 1 }) { f?.(); }'), 1);
