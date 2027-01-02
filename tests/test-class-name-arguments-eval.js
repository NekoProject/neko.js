import assert from 'neko:assert';

const encoder = new TextEncoder();
const parses = source => new Function(source);
const parsesInModule = source => neko.engine.compile(encoder.encode(source), 'module.js');

for (const name of [ 'arguments', 'eval', '\\u0061rguments', 'ev\\u{61}l' ]) {
    for (const source of [
        `class ${name} {}`,
        `class ${name} extends Object {}`,
        `(class ${name} {});`,
        `(class ${name} extends Object {});`,
        `({ x: class ${name} {} });`,
        `{ class ${name} {} }`,
        `() => class ${name} {};`,
        `(x = class ${name} {}) => x;`,
        `class A extends (class ${name} {}) {}`,
        `class A { [class ${name} {}]() {} }`,
        `class A { static { class ${name} {} } }`,
        `class A { x = class ${name} {}; }`,
    ]) {
        assert.throws(() => parses(source), SyntaxError, source);
        assert.throws(() => parses(`"use strict"; ${source}`), SyntaxError, `strict: ${source}`);
        assert.throws(() => (0, eval)(source), SyntaxError, `eval: ${source}`);
        assert.throws(() => parsesInModule(source), SyntaxError, `module: ${source}`);
    }

    for (const source of [ `export class ${name} {}`, `export default class ${name} {}` ]) {
        assert.throws(() => parsesInModule(source), SyntaxError, source);
    }
}

// Only the class itself can't have these names.
for (const [ source, expected ] of [
    [ 'return ({ arguments: class {} }).arguments.name;', 'arguments' ],
    [ 'return ({ eval: class {} }).eval.name;', 'eval' ],
    [ 'var arguments = class {}; return arguments.name;', 'arguments' ],
    [ 'return new (class { arguments() { return 1; } })().arguments();', 1 ],
    [ 'return class { static eval = 1; }.eval;', 1 ],
    [ 'return class { static #arguments = 1; static x = this.#arguments; }.x;', 1 ],
    [ 'return new (class extends arguments[0] {})().x;', 1 ],
    [ 'return class { static x = eval("1"); }.x;', 1 ],
    [ 'return class Arguments {}.name;', 'Arguments' ],
]) {
    assert.equal(parses(source)(class { x = 1; }), expected, source);
}

// Sloppy code after a class can still use both names.
assert.equal(parses('class A {} var eval = 1; return eval;')(), 1);
