import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const attempt = code => `try { ${code} } catch (e) { out.push(e.name); }`;
const programs = [];

for (const wrap of [
    code => `with ({}) { ${code} }`,
    code => `with ({ x: 1, [Symbol.unscopables]: { x: true } }) { ${code} }`,
    code => `(function () { with ({}) { ${code} } })();`,
    code => `with ({}) { (function () { 'use strict'; ${code} })(); }`,
    code => `eval(${JSON.stringify(`with ({}) { ${code} }`)});`,
]) {
    // What is evaluated and thrown, and then the value of x.
    for (const [ assign, afterConst, beforeDeclaration, afterLet ] of [
        [ 'x = log(3);', '3,TypeError,8', '3,ReferenceError,8', '3,3' ],
        [ 'x += log(3);', '3,TypeError,8', 'ReferenceError,8', '3,11' ],
        [ 'x++;', 'TypeError,8', 'ReferenceError,8', '9' ],
        [ 'x ||= log(3);', '8', 'ReferenceError,8', '8' ],
        [ 'x ??= log(3);', '8', 'ReferenceError,8', '8' ],
        [ 'x &&= log(3);', '3,TypeError,8', 'ReferenceError,8', '3,3' ],
        [ '[ x = log(3) ] = [];', '3,TypeError,8', '3,ReferenceError,8', '3,3' ],
        [ 'for (x of [ log(3) ]);', '3,TypeError,8', '3,ReferenceError,8', '3,3' ],
    ]) {
        const code = attempt(wrap(assign));

        programs.push(
            [ `const x = 8; ${code}`, afterConst ],
            [ `${code} const x = 8;`, beforeDeclaration ],
            [ `${code} let x = 8;`, beforeDeclaration ],
            [ `let x = 8; ${code}`, afterLet ],
        );
    }
}

// The object of the `with` statement comes first.
programs.push([ 'const x = 8; const o = { x: 1 }; with (o) { x = log(3); } out.push(o.x);', '3,3,8' ]);

// The variables at the top level of a script are global, but files are modules. So all programs are
// one script for `neko eval`, and each has a name of its own for x.
const script = programs.map(([ source ], i) =>
    `out = []; ${source} out.push(x); console.log(out.join());`.replace(/\bx\b/g, `x${i}`)
).join('\n');
const { stdout, stderr } = await runProgram([
    neko.exePath,
    'eval',
    `var out; var log = value => { out.push(value); return value; };\n${script}`,
], { stdin: 'ignore' });
const results = stdout.split('\n').map(line => line.trim());

assert.eq(results.length, programs.length, stderr);

for (const [ i, [ source, expected ] ] of programs.entries()) {
    assert.eq(results[i], expected, source);
}
