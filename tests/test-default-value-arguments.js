import assert from 'neko:assert';

const run = expression => new Function(`return ${expression};`)();

// A variable called `arguments` in the body is not the arguments object that the default values see.
for (const [ expression, expected ] of [
    [ '(function (a = () => typeof arguments) { var arguments = 4; return `${a()} ${arguments}`; })()', 'object 4' ],
    [ '(function (a = () => typeof arguments) { function arguments() {} return `${a()} ${typeof arguments}`; })()', 'object function' ],
    [ '(function (a = () => { arguments = 4; }) { var arguments; a(); return typeof arguments; })()', 'object' ],
    [ '(function (a = (arguments = 4)) { var arguments; return arguments; })()', 4 ],
    [ '(function (a = 1) { var arguments; return arguments.length; })(1, 2)', 2 ],
    [ '(function* (a = () => typeof arguments) { var arguments = 4; yield `${a()} ${arguments}`; })().next().value', 'object 4' ],
    // Without one, there is only one variable.
    [ '(function (a = () => arguments) { arguments = 4; return a(); })()', 4 ],
]) {
    assert.eq(run(expression), expected, expression);
}
