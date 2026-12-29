import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const run = body => new Function(body)();

// A function in a block of a direct eval() stays in the block if there is a lexical variable of
// the same name around the eval().
for (const block of [
    '{ function x() {} }',
    'if (1) function x() {}',
    'switch (0) { case 0: function x() {} }',
    '{ { function x() {} } }',
    '{ function x() {} } { function x() {} }',
]) {
    const call = `eval(${JSON.stringify(block)});`;

    for (const [ body, expected ] of [
        [ `let x = 1; ${call} return x;`, 1 ],
        [ `const x = 1; ${call} return x;`, 1 ],
        [ `class x {} ${call} return x.toString();`, 'class x {}' ],
        [ `{ let x = 1; { ${call} } return x; }`, 1 ],
        [ `{ let x = 1; ${call} } return typeof x;`, 'undefined' ],
        [ `for (let x of [ 1 ]) { ${call} return x; }`, 1 ],
        [ `try { throw [ 1 ]; } catch ([ x ]) { ${call} return x; }`, 1 ],
        [ `let x = 1; eval(${JSON.stringify(call)}); return x;`, 1 ],
        [ `eval(${JSON.stringify(`let x = 1; ${call}`)}); return typeof x;`, 'undefined' ],
        [ `{ function* x() {} ${call} } return typeof x;`, 'undefined' ],
        // eval() adds the variable to the function that calls it.
        [ `let x = 1; (() => { ${call} })(); return x;`, 1 ],
        [ `let x = 1; return (() => { ${call} return typeof x; })();`, 'function' ],
    ]) {
        assert.eq(run(body), expected, body);
    }
}

assert.eq(run('let x = 1; eval("{ function x() { return 2; } x = x(); globalThis.inner = x; }"); return x;'), 1);
assert.eq(globalThis.inner, 2);
delete globalThis.inner;

// A `var` and a function outside of a block still conflict.
for (const code of [ 'var x;', '{ var x; }', 'function x() {}' ]) {
    assert.throws(() => run(`let x = 1; eval("${code}");`), SyntaxError, code);
}

// The lexical variables of a script are global.
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    let a = 1; eval('{ function a() {} }'); console.log(a);
    const b = 2; { eval('{ function b() {} }'); console.log(b); }
    eval('{ function c() {} }'); let c = 3; console.log(c);
    eval('{ function d() {} }'); console.log(typeof d, typeof globalThis.d);
` ], { stdin: 'ignore' });

assert.eq(stdout, '1\n2\n3\nfunction function', stderr);
