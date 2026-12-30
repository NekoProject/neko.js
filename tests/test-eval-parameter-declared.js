import assert from 'neko:assert';

const run = (params, args, body) => new Function(`return (function (${params}) { ${body} })(${args});`)();

// If the parameter list has more than names in it, what a direct eval() declares with the name of a parameter is
// another variable. It hides the parameter, has no value at first, and can be deleted.
for (const [ params, args ] of [
    [ 'x = 3', '' ],
    [ 'x, y = 1', '3' ],
    [ 'x, ...y', '3' ],
    [ '{ x }', '{ x: 3 }' ],
    [ '[ x ]', '[ 3 ]' ],
    [ '{ x = 3 }', '{}' ],
    [ '...[ x ]', '3' ],
]) {
    for (const [ body, expected ] of [
        [ 'eval("var x"); return x;', undefined ],
        [ 'eval("var x"); return eval("x");', undefined ],
        [ 'eval("eval(\'var x\')"); return x;', undefined ],
        [ 'eval("var x"); return (() => eval("x"))();', undefined ],
        [ 'const get = () => x; eval("var x = 4"); return get();', 4 ],
        [ 'eval("var x = 4"); return x;', 4 ],
        [ 'eval("var x = 4"); eval("var x"); return x;', 4 ],
        [ 'eval("function x() {}"); return typeof x;', 'function' ],
        [ 'eval("{ function x() {} }"); return typeof x;', 'function' ],
        [ 'eval("var x"); x = 5; return `${delete x} ${x}`;', 'true 3' ],
        [ 'eval("var x = 4; delete x"); return eval("x");', 3 ],
        // Without such a declaration, x is the parameter.
        [ 'eval(""); return x;', 3 ],
        [ 'eval("x = 4"); return `${delete x} ${x}`;', 'false 4' ],
        [ 'eval("let x = 4"); return x;', 3 ],
        [ 'eval("\'use strict\'; var x = 4"); return x;', 3 ],
        [ '(() => eval("var x = 4"))(); return x;', 3 ],
        // If the body declares x, too, there is no other variable.
        [ 'var x; eval("var x"); return x;', 3 ],
        [ 'eval("var x = 4"); if (0) { var x; } return `${delete x} ${x}`;', 'false 4' ],
        [ 'function x() {} eval("var x"); return typeof x;', 'function' ],
    ]) {
        assert.eq(run(params, args, body), expected, `${params}: ${body}`);
    }
}

// A default value sees the parameter.
assert.eq(run('x = 3, get = () => x', '', 'eval("var x = 4"); return `${get()} ${x}`;'), '3 4');
assert.eq(run('x = 3, get = () => eval("x")', '', 'eval("var x = 4"); return `${get()} ${x}`;'), '3 4');

// There is only one variable if all parameters are just names.
for (const params of [ 'x', 'x, y' ]) {
    assert.eq(run(params, '3', 'eval("var x"); return x;'), 3);
    assert.eq(run(params, '3', 'eval("var x = 4"); return `${delete x} ${x} ${arguments[0]}`;'), 'false 4 4');
}

const many = Array.from({ length: 40 }, (_, i) => `x${i}`);
assert.eq(run(`{ ${many} }`, '{ x7: 3, x8: 3 }', 'eval("var x7"); return `${x7} ${x8}`;'), 'undefined 3');

for (const [ expression, expected ] of [
    [ '((x = 3) => { eval("var x"); return x; })()', undefined ],
    [ '((x = 3) => eval("var x; x"))()', undefined ],
    [ '({ method(x = 3) { eval("var x"); return x; } }).method()', undefined ],
    [ '(function* (x = 3) { yield x; eval("var x"); yield x; delete x; yield x; })()', [ 3, undefined, 3 ] ],
    // The parameter hides the name of the function.
    [ '(function x({ x }) { eval("var x"); return `${x} ${delete x} ${x}`; })({ x: 3 })', 'undefined true 3' ],
    [ '(function (arguments = 3) { eval("var arguments"); return `${arguments} ${delete arguments} ${arguments}`; })()', 'undefined true 3' ],
]) {
    const value = new Function(`return ${expression};`)();
    assert.eq(Array.isArray(expected) ? [ ...value ] : value, expected, expression);
}
