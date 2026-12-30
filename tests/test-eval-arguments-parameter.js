import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// A parameter called `arguments` replaces the arguments object, also if there is a direct eval().
for (const [ params, args ] of [
    [ 'arguments', '4' ],
    [ 'arguments = 4', '' ],
    [ '{ arguments }', '{ arguments: 4 }' ],
    [ '{ arguments } = { arguments: 4 }', '' ],
    [ 'a = 1, arguments = 4', '' ],
]) {
    for (const body of [
        'eval(""); return arguments;',
        'return eval("arguments");',
        'eval(""); return (() => arguments)();',
        '(() => eval(""))(); return arguments;',
        '(function () { eval(""); })(); return arguments;',
        'return (() => eval("arguments"))();',
    ]) {
        assert.eq(run(`(function (${params}) { ${body} })(${args})`), 4, `${params}: ${body}`);
    }

    assert.eq(run(`(function (${params}) { arguments = 5; return eval("arguments"); })(${args})`), 5, params);
    assert.eq(run(`(function (${params}) { eval("arguments = 5"); return arguments; })(${args})`), 5, params);
    assert.eq(run(`(function (${params}) { eval("var arguments = 5"); return arguments; })(${args})`), 5, params);
}

assert.eq(run('(function (...arguments) { eval(""); return arguments.concat(5); })(4)'), [ 4, 5 ]);
assert.eq(run('(function* (arguments) { eval(""); yield arguments; })(4).next().value'), 4);
assert.eq(run('({ method(arguments) { eval(""); return arguments; } }).method(4)'), 4);
