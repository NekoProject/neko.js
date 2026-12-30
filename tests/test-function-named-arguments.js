import assert from 'neko:assert';

const run = body => new Function(`return (function arguments() { ${body} })(1, 2);`)();

// The arguments object hides the name of a function expression that is called `arguments`.
for (const body of [
    'return arguments.length;',
    'eval(""); return arguments.length;',
    'return (() => eval("arguments.length"))();',
    '(function () { eval(""); })(); return arguments.length;',
    '(function () { eval(""); })(); return (() => eval("arguments.length"))();',
    '(function () { eval(""); })(); return eval("arguments.length");',
]) {
    assert.eq(run(body), 2, body);
}
