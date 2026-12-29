import assert from 'neko:assert';

const run = body => new Function(body)();

// A variable that a direct eval() declares keeps its value if it exists already.
for (const [ body, expected ] of [
    [ 'eval("var x = 1"); eval("var x"); return x;', 1 ],
    [ 'eval("var x = 1"); eval("if (0) { function x() {} }"); return x;', 1 ],
    [ 'eval("var x = 1"); try { throw 2; } catch (x) { eval("var x"); } return x;', 1 ],
    [ 'eval("function x() {} var x"); return typeof x;', 'function' ],
    [ 'eval("var x; function x() {}"); return typeof x;', 'function' ],
    [ 'return eval("var y = typeof x; function x() {} { function x() {} } y");', 'function' ],
    [ 'var log = []; for (var i = 0; i < 3; i++) { eval("var n; n = (n || 0) + 1; log.push(n)"); } return log.join();', '1,2,3' ],
    [ 'eval("var x = 1"); (() => { eval("var x"); if (x !== undefined) { throw x; } })(); return x;', 1 ],

    [ 'eval("var x = 1"); eval("function x() {}"); return typeof x;', 'function' ],
    [ 'eval("var x"); return x;', undefined ],
    [ 'eval("var x = 1"); delete x; eval("var x"); return x;', undefined ],
    // Object.prototype has these names, too.
    [ 'eval("var toString, constructor, __proto__"); return `${toString} ${constructor} ${__proto__}`;', 'undefined undefined undefined' ],
]) {
    assert.eq(run(body), expected, body);
}
