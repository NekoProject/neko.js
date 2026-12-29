import assert from 'neko:assert';

const run = body => new Function(body)();

for (const assign of [
    'x = 5;',
    'x += 5;',
    '[ x ] = [ 5 ];',
    'eval("x = 5");',
    'eval("(() => { x = 5; })()");',
    '(() => { x = 5; })();',
    '(() => { eval(""); x = 5; })();',
    '(() => { eval("x = 5"); })();',
    '(function () { eval("x = 5"); })();',
]) {
    assert.eq(run(`return (function x() { ${assign} return typeof x; })();`), 'function', assign);
    assert.throws(() => run(`"use strict"; (function x() { ${assign} })();`), TypeError, `strict: ${assign}`);
}
