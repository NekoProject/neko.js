import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// What a function declares hides the name of the function expression, also when a direct
// eval() or a default value uses that name.
for (const [ expression, expected ] of [
    [ '(function x() { var x = 4; eval(""); return x; })()', 4 ],
    [ '(function x(x) { eval(""); return x; })(4)', 4 ],
    [ '(function x({ x }) { eval(""); return x; })({ x: 4 })', 4 ],
    [ '(function x(x = 4) { eval(""); return x; })()', 4 ],
    [ '(function x() { function x(a) {} eval(""); return x.length; })()', 1 ],
    [ '(function x() { l: function x(a) {} eval(""); return x.length; })()', 1 ],
    [ '(function x() { var x = 4; eval("x = 5"); return x; })()', 5 ],
    [ '(function x() { var x = 4; (() => eval("x = 5"))(); return x; })()', 5 ],
    [ '(function x() { var x = 4; return (function y() { return eval("x"); })(); })()', 4 ],
    [ '(function x(a = x) { var x = 4; return typeof a + x; })()', 'function4' ],
    [ '(function x(a = () => x) { var x = 4; return typeof a() + x; })()', 'function4' ],
    [ '(function x(a = eval("x")) { var x = 4; return typeof a + x; })()', 'function4' ],
]) {
    assert.eq(run(expression), expected, expression);
    assert.eq(run(`(function () { "use strict"; return ${expression.replace('l: ', '')}; })()`), expected, `strict: ${expression}`);
}

assert.eq(run('(function arguments() { eval(""); return typeof arguments; })()'), 'object');

// QuickJS looks up names in another way when a function has many variables.
const many = Array.from({ length: 200 }, (_, i) => `var v${i};`).join(' ');

assert.eq(run(`(function x() { ${many} var x = 4; eval(""); return x; })()`), 4);
assert.eq(run(`(function x(a = x) { ${many} var x = 4; return typeof a + x; })()`), 'function4');
