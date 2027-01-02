import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// If several parameters have the same name, the last one counts, in a direct eval() too.
for (const [ params, args ] of [
    [ 'x, x', '1, 2' ],
    [ 'x, x, x', '0, 1, 2' ],
    [ 'x, y, x', '1, 3, 2' ],
    [ 'x, x, y', '1, 2, 3' ],
    [ 'y, x, y, x', '3, 1, 3, 2' ],
]) {
    for (const [ body, expected ] of [
        [ 'return eval("x");', 2 ],
        [ 'return (() => eval("x"))();', 2 ],
        [ 'return (function () { return eval("x"); })();', 2 ],
        [ 'return (() => { "use strict"; return eval("x"); })();', 2 ],
        [ 'return eval("(() => x)()");', 2 ],
        [ 'return eval("eval(\'x\')");', 2 ],
        [ 'return eval("(() => eval(\'x\'))()");', 2 ],
        [ 'with ({}) { return eval("x"); }', 2 ],
        [ 'eval("x = 4"); return x;', 4 ],
        [ '(() => eval("x = 4"))(); return x;', 4 ],
        [ 'eval("(() => { x = 4; })()"); return x;', 4 ],
        [ 'x = 4; return eval("x");', 4 ],
        [ 'eval("var x"); return x;', 2 ],
        [ 'eval("var x = 4"); return x;', 4 ],
        [ 'eval("function x() {}"); return typeof x;', 'function' ],
        [ 'eval("{ function x() {} }"); return typeof x;', 'function' ],
        [ 'function x() {} return eval("typeof x");', 'function' ],
    ]) {
        assert.eq(run(`(function (${params}) { ${body} })(${args})`), expected, `${params}: ${body}`);
        assert.eq(run(`(function* (${params}) { ${body} })(${args}).next().value`), expected, `${params}: ${body}`);
    }
}

// Each parameter still has its own place in the arguments object.
assert.eq(run('(function (x, x) { eval("x = 4"); return [ ...arguments ]; })(1, 2)'), [ 1, 4 ]);
assert.eq(run('(function (x, x) { arguments[0] = 4; return eval("x"); })(1, 2)'), 2);
assert.eq(run('(function (x, x) { arguments[1] = 4; return eval("x"); })(1, 2)'), 4);

// The last parameter also counts if it gets no value.
assert.eq(run('(function (x, x) { return eval("x"); })(1)'), undefined);

assert.eq(run('(function (arguments, arguments) { return eval("arguments"); })(1, 2)'), 2);
assert.eq(new Function('x', 'x', 'return eval("x");')(1, 2), 2);
