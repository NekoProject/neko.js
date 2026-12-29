import assert from 'neko:assert';

const run = body => new Function(body)();

// What a direct eval() declares belongs to the function around it, also in a catch clause whose
// parameter has the same name, and in a `with` statement.
for (const [ body, expected ] of [
    [ 'try { throw 1; } catch (x) { eval("{ function x() {} }"); return x; }', 1 ],
    [ 'try { throw 1; } catch (x) { eval("{ function x() {} }"); } return typeof x;', 'function' ],
    [ 'try { throw 1; } catch (x) { eval("if (0) { function x() {} }"); } return x;', undefined ],
    [ 'var x = 2; try { throw 1; } catch (x) { eval("{ function x() {} }"); return x; }', 1 ],
    [ 'var x = 2; try { throw 1; } catch (x) { eval("{ function x() {} }"); } return typeof x;', 'function' ],
    [ 'try { throw 1; } catch (x) { eval("function x() {}"); return x; }', 1 ],
    [ 'try { throw 1; } catch (x) { eval("function x() {}"); } return typeof x;', 'function' ],
    [ 'try { throw 1; } catch (x) { eval("var x"); } return x;', undefined ],
    [ 'let x = 2; try { throw 1; } catch (x) { eval("{ function x() {} }"); } return x;', 2 ],
    // An assignment still finds the parameter.
    [ 'try { throw 1; } catch (x) { eval("var x = 5"); return x; }', 5 ],
    [ 'try { throw 1; } catch (x) { eval("var x = 5"); } return x;', undefined ],

    [ 'var object = { x: 1 }; with (object) { eval("{ function x() {} }"); } return object.x;', 1 ],
    [ 'with ({ x: 1 }) { eval("{ function x() {} }"); } return typeof x;', 'function' ],
]) {
    assert.eq(run(body), expected, body);
}

assert.throws(() => run('let x; try { throw 1; } catch (x) { eval("var x"); }'), SyntaxError);
assert.eq((0, eval)('try { throw 1; } catch (caught) { eval("{ function caught() {} }"); } typeof globalThis.caught;'), 'function');
