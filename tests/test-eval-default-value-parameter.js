import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// Code in a direct eval() uses the same parameters as the default values and the body around it.
for (const [ expression, expected ] of [
    [ '((x, y = eval("x = 5")) => x)(1)', 5 ],
    [ '((x, get = () => eval("x")) => { x = 7; return get(); })(1)', 7 ],
    [ '((x, set = () => eval("x = 7")) => { set(); return x; })(1)', 7 ],
    [ '((x, set = () => eval("x = 7")) => { set(); return eval("x"); })(1)', 7 ],
    [ '((x, get = eval("() => x")) => { x = 7; return get(); })(1)', 7 ],
    [ '((x, get = () => x) => { eval("x = 7"); return get(); })(1)', 7 ],
    [ '((x, get = () => x) => (() => { x = 7; return eval("get()"); })())(1)', 7 ],
    [ '(() => { "use strict"; return ((x, get = () => x) => { eval("x = 7"); return get(); })(1); })()', 7 ],
    [ '(() => { "use strict"; return ((x, get = () => x) => { eval("var x = 7"); return `${x} ${get()}`; })(1); })()', '1 1' ],
    // A variable that eval() declares hides the parameter in the body only.
    [ '((x, get = () => x) => { eval("var x = 7"); return `${x} ${get()}`; })(1)', '7 1' ],
    [ '((x, get = () => x) => { eval("var x = 7; delete x"); x = 8; return `${x} ${get()}`; })(1)', '8 8' ],
    [ '((x, get = () => x) => { var x; eval("var x = 7"); return `${x} ${get()}`; })(1)', '7 1' ],
    // A default value can declare variables, too, but not with the name of a parameter.
    [ '((x, get = eval("var y = 2; () => y")) => { var y = 7; return `${y} ${get()}`; })(1)', '7 2' ],
]) {
    assert.eq(run(expression), expected, expression);
}

assert.throws(() => run('((x, y = eval("var x")) => x)(1)'), SyntaxError);
assert.throws(() => run('((x = eval("y"), y = 1) => x)()'), ReferenceError);
