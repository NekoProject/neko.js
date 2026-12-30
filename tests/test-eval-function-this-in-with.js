import assert from 'neko:assert';

const run = body => new Function(body)();
const isGlobal = 'function x() { return this === globalThis; }';
const isUndefined = 'function x() { "use strict"; return this === undefined; }';

// In a `with` statement, a function that a direct eval() declares is called without an object, as elsewhere.
for (const [ params, args ] of [
    [ '', '' ],
    [ 'x', '3' ],
    [ 'x = 3', '' ],
    [ '{ x }', '{ x: 3 }' ],
    [ '...x', '3' ],
    [ 'y = 1', '' ],
]) {
    for (const code of [ isGlobal, isUndefined, isGlobal.replace('function x', 'var x = function '), `eval('${isGlobal}')` ]) {
        const declare = `eval(${JSON.stringify(code)});`;

        for (const call of [ 'x()', 'x``', 'x(...[ 1 ])', '(() => x())()', '(function () { return x(); })()', 'eval("x()")' ]) {
            for (const body of [
                `with ({}) { return (function (${params}) { ${declare} return ${call}; })(${args}); }`,
                `return (function (${params}) { ${declare} with ({}) { return ${call}; } })(${args});`,
                `return (function (${params}) { with ({}) { ${declare} return ${call}; } })(${args});`,
            ]) {
                assert.eq(run(body), true, body);
            }
        }
    }
}

// A method of the object still gets the object.
for (const body of [
    'with ({ z: 5, x() { return this.z; } }) { return (function (y = 1) { eval("var y"); return x(); })(); }',
    'return (function (x = 3) { eval("var x"); with ({ z: 5, x() { return this.z; } }) { return x(); } })();',
    'return (function (x = 3) { eval("var o = { z: 5, x() { return this.z; } }"); with (o) { return x(); } })();',
]) {
    assert.eq(run(body), 5, body);
}
