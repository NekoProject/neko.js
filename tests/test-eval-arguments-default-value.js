import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

for (const [ expression, expected ] of [
    // A default value and the body share the arguments object.
    [ '(function (a = (arguments = 4)) { eval(""); return arguments; })()', 4 ],
    [ '(function (a = eval("arguments = 4")) { return arguments; })()', 4 ],
    [ '(function (a = () => arguments) { arguments = 4; eval(""); return a(); })()', 4 ],
    [ '(function (a = () => arguments) { eval("arguments = 4"); return a(); })()', 4 ],
    [ '(function (a = () => eval("arguments = 4")) { a(); return arguments; })()', 4 ],
    // eval() in a function or class in a default value finds it.
    [ '(function (a = () => eval("typeof arguments")) { return a(); })()', 'object' ],
    [ '(function (a = () => eval("arguments").length) { return a(); })(undefined, 2)', 2 ],
    [ '(function (a = class { static [eval("typeof arguments")]() {} }) { return "object" in a; })()', true ],
    // `var arguments` in the body is another variable, with the same value at first.
    [ '(function (a = () => typeof arguments) { var arguments = 4; eval(""); return `${a()} ${arguments}`; })()', 'object 4' ],
    [ '(function (a = eval("arguments = 4")) { var arguments; return arguments; })()', 4 ],
    // In eval(), it has no value at first, and can be deleted.
    [ '(function (a = () => typeof arguments) { eval("var arguments = 4"); return `${a()} ${arguments}`; })()', 'object 4' ],
    [ '(function (a = 1) { eval("var arguments"); return typeof arguments; })()', 'undefined' ],
    [ '(function (a = 1) { eval("var arguments = 4"); return `${delete arguments} ${typeof arguments}`; })()', 'true object' ],
]) {
    assert.eq(run(expression), expected, expression);
}
