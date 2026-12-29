import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// A variable that a direct eval() declares hides the name of the function expression.
for (const [ body, expected ] of [
    [ 'eval("var x = 4"); return x;', 4 ],
    [ 'eval("function x(a) {}"); return x.length;', 1 ],
    [ 'eval("var x = 4"); return eval("x");', 4 ],
    [ 'eval("var x = 4"); return (() => x)();', 4 ],
    [ 'x; (() => x)(); eval("var x = 4"); return x;', 4 ],
    [ 'eval("var x = 4"); x = 5; return x;', 5 ],
    [ 'eval("var x = 4"); x += 1; x++; return x;', 6 ],
    [ 'eval("var x"); [ x ] = [ 5 ]; return x;', 5 ],
    [ 'eval("var x = 4"); (() => { x++; })(); return x;', 5 ],
    [ 'eval("var x = () => 4"); return x();', 4 ],
    // A variable that eval() declared can be deleted, the name of the function can't.
    [ 'eval("var x = 4"); return `${delete x} ${typeof x} ${delete x}`;', 'true function false' ],
]) {
    assert.eq(run(`(function x() { ${body} })()`), expected, body);
}

assert.eq(run('(function x(a = eval("var x = 4"), b = x) { return b + x; })()'), 8);

// In strict mode, eval() keeps its variables to itself.
assert.eq(run('(function x() { "use strict"; eval("var x = 4"); return typeof x; })()'), 'function');
