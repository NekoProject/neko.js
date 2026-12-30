import assert from 'neko:assert';

// Modules are strict, so the functions around the strict code come from new Function().
const run = body => new Function('log', body)(value => {
    evaluated.push(value);

    return value;
});
let evaluated;

const strict = [
    code => `(function () { 'use strict'; ${code} })();`,
    code => `(() => { 'use strict'; ${code} })();`,
    code => `(() => { 'use strict'; (() => { ${code} })(); })();`,
    code => `eval("'use strict'; ${code}");`,
    code => `eval("(() => { 'use strict'; ${code} })()");`,
    code => `(() => { 'use strict'; eval("${code}"); })();`,
    code => `with ({}) { (() => { 'use strict'; ${code} })(); }`,
    code => `class A { static { ${code} } }`,
    code => `class A { [(() => { ${code} })()]() {} }`,
];

for (const wrap of strict) {
    for (const assign of [ 'f = log(5);', 'f += log(5);', 'f &&= log(5);', '[ f ] = [ log(5) ];', '({ f = log(5) } = {});' ]) {
        const source = `return (function f() { ${wrap(assign)} })();`;

        evaluated = [];
        assert.throws(() => run(source), TypeError, source);
        assert.deepEqual(evaluated, [ 5 ], `the value is evaluated first: ${source}`);
    }

    // These don't assign, because the function is not null.
    for (const assign of [ 'f ||= log(5);', 'f ??= log(5);' ]) {
        const source = `return (function f() { ${wrap(assign)} return typeof f; })();`;

        evaluated = [];
        assert.eq(run(source), 'function', source);
        assert.deepEqual(evaluated, [], source);
    }
}

// These parts of a class belong to the function around it.
assert.throws(() => run('(function f() { class A { [f = 5]() {} } })();'), TypeError, 'computed key');
assert.throws(() => run('(function f() { class A extends (f = Object) {} })();'), TypeError, 'extends');
assert.eq(run('return (function f() { class A { [f]() {} } f = 5; return typeof f; })();'), 'function', 'after a class');

// Another variable of that name can be assigned.
assert.eq(run(`return (function f() { var f = 1; (() => { 'use strict'; f = 5; })(); return f; })();`), 5);
assert.eq(run(`return (function f() { eval('var f = 1'); (() => { 'use strict'; f = 5; })(); return f; })();`), 5);
assert.eq(run(`return (function f() { with ({ f: 1 }) { (() => { 'use strict'; f = 5; })(); return f; } })();`), 5);
