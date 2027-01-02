import assert from 'neko:assert';

// This module is strict code, so what eval() declares here is local to the code of that eval(). Another eval() in it
// must use the same variables, not copies of their values.
const inner = code => `eval(${JSON.stringify(code)})`;

for (const [ code, expected ] of [
    [ `var x = 1; ${inner('x = 2')}; x`, 2 ],
    [ `let x = 1; ${inner('x = 2')}; x`, 2 ],
    [ `function x() {} ${inner('x = 2')}; x`, 2 ],
    [ `var x; ${inner('[ x ] = [ 2 ]')}; x`, 2 ],
    [ `var x = 1; ${inner('x++')}; x++; ${inner('x++')}; x`, 4 ],
    [ `var x = 1; ${inner(inner('x = 2'))}; x`, 2 ],
    [ `var x = 1; ${inner('var x = 3; x++')}; x`, 1 ],
    [ `var x = 1; { let y = 2; ${inner('x = y; y = 3')}; x += y; } x`, 5 ],
    [ `if (true) { var x = 1; } ${inner('x = 2')}; x`, 2 ],
    [ `for (var x of [ 1, 2 ]) { ${inner('x *= 5')}; } x`, 10 ],
    [ `var x = 1; (() => ${inner('x = 2')})(); x`, 2 ],
    // A function from the inner eval() sees later assignments, and the other way round.
    [ `var x = 1; var get = ${inner('() => x')}; x = 2; get()`, 2 ],
    [ `var x = 1; var next = ${inner('() => ++x')}; next(); next(); x`, 3 ],
    [ `var x = 1; var get = ${inner('() => x')}, set = ${inner('v => { x = v; }')}; set(2); get()`, 2 ],
]) {
    assert.eq(eval(code), expected, code);
    assert.eq((0, eval)(`'use strict'; ${code}`), expected, `indirect eval: ${code}`);
    assert.eq(new Function(`return eval(${JSON.stringify(`'use strict'; ${code}`)});`)(), expected, `function: ${code}`);
}
