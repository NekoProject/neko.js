import assert from 'neko:assert';

const run = (body, params = '') => new Function(`return (function (${params}) { ${body} })([ 1 ], 2);`)();

// What a direct eval() declares as `arguments` is the variable that holds the arguments object.
for (const [ body, expected ] of [
    [ 'eval("var arguments = 4"); return arguments;', 4 ],
    [ 'eval("var arguments = 4"); return eval("arguments");', 4 ],
    [ 'eval("var arguments = 4"); return (() => arguments)();', 4 ],
    [ 'const get = () => arguments; eval("var arguments = 4"); return get();', 4 ],
    [ 'eval("var { arguments } = { arguments: 4 }"); return arguments;', 4 ],
    [ 'eval("for (var arguments of [ 3, 4 ]);"); return arguments;', 4 ],
    [ 'eval("eval(\'var arguments = 4\')"); return arguments;', 4 ],
    [ 'eval("function arguments(a) {}"); return typeof arguments;', 'function' ],
    [ 'eval("var arguments"); return arguments.length;', 2 ],
    [ 'eval("var arguments = 4"); return `${delete arguments} ${arguments}`;', 'false 4' ],
    // These have variables of their own.
    [ '(() => eval("var arguments = 4"))(); return arguments.length;', 2 ],
    [ '(function () { eval("var arguments = 4"); })(); return arguments.length;', 2 ],
    [ 'eval("let arguments = 4"); return arguments.length;', 2 ],
    [ 'eval("\'use strict\'; eval(\'\')"); return arguments.length;', 2 ],
]) {
    assert.eq(run(body), expected, body);
}

// It is another variable if the parameter list has more than names in it: it has no value at first, and can be deleted.
for (const params of [ '...a', 'a, ...b', '{ a }', '[ a ]', '{ ...a }', 'a = 1' ]) {
    for (const [ body, expected ] of [
        [ 'eval("var arguments"); return typeof arguments;', 'undefined' ],
        [ 'eval("var arguments"); return eval("typeof arguments");', 'undefined' ],
        [ 'eval("var arguments = 4"); return arguments;', 4 ],
        [ 'eval("var arguments = 4"); return (() => eval("arguments"))();', 4 ],
        [ 'eval("var arguments = 4"); return `${delete arguments} ${arguments.length}`;', 'true 2' ],
        [ 'eval("arguments = 4"); return `${delete arguments} ${arguments}`;', 'false 4' ],
        [ 'var arguments; eval("var arguments"); return arguments.length;', 2 ],
    ]) {
        assert.eq(run(body, params), expected, `${params}: ${body}`);
    }
}
