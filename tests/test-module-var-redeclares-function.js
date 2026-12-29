import assert from 'neko:assert';

const encoder = new TextEncoder();
const parse = source => neko.engine.compile(encoder.encode(source), 'module.js');

// A function declaration of a module is lexical, like `let`. That of a script or a function body
// is like `var`, so these sources are valid there.
for (const [ fn, declaration ] of [
    'function x() {}',
    'async function x() {}',
    'function* x() {}',
    'export function x() {}',
    'export default function x() {}',
].flatMap(fn => [
    '{ var x; }',
    '{ { var x; } }',
    'for (var x of []);',
    'try {} catch { var x; }',
].map(declaration => [ fn, declaration ]))) {
    assert.throws(() => parse(fn + declaration), SyntaxError, fn + declaration);
    assert.throws(() => parse(declaration + fn), SyntaxError, declaration + fn);
}

for (const source of [
    'function x() {} { let x; }',
    'function x() {} { function x() {} }',
    '{ function x() {} } { var x; }',
    'function x() { var x; { var x; } }',
    'function f() { function x() {} { var x; } }',
]) {
    parse(source);
}

new Function('function x() {} { var x; }');
(0, eval)('function x() {} { var x; }');
