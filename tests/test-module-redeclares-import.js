import assert from 'neko:assert';

const encoder = new TextEncoder();
const parse = source => neko.engine.compile(encoder.encode(source), 'module.js');

const imports = [
    'import x from "neko:path";',
    'import { x } from "neko:path";',
    'import { y as x } from "neko:path";',
    'import * as x from "neko:path";',
    'import y, { x } from "neko:path";',
];

for (const declaration of [
    'let x;',
    'const x = 1;',
    'class x {}',
    'using x = null;',
    'await using x = null;',
    'const { a: [ x ] } = { a: [] };',
    'var x;',
    'function x() {}',
    'async function x() {}',
    'function* x() {}',
    'export let x;',
    'export function x() {}',
    'export default function x() {}',
    'export default class x {}',
    // A `var` belongs to the module, whatever block it is in.
    '{ var x; }',
    '{ { var x; } }',
    'for (var x of []);',
    'try {} catch (x) { var x; }',
]) {
    // Imports are hoisted, so the order doesn't matter.
    for (const source of imports.flatMap(line => [ line + declaration, declaration + line ])) {
        assert.throws(() => parse(source), SyntaxError, source);
    }
}

for (const declaration of [
    '{ let x; }',
    '{ function x() {} }',
    'for (let x of []);',
    'try {} catch (x) {}',
    '(function x() { var x; });',
    '(x => { { var x; } });',
    '(class x {});',
    'export { x };',
    'export default x;',
    'export { x } from "neko:path";',
]) {
    for (const source of imports.flatMap(line => [ line + declaration, declaration + line ])) {
        parse(source);
    }
}
