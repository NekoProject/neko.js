import assert from 'neko:assert';

const encoder = new TextEncoder();
const parses = source => new Function(source);
const parsesInModule = source => neko.engine.compile(encoder.encode(source), 'module.js');

const parameters = [
    '{ x }',
    '[ x ]',
    '{ a: x }',
    '{ a: [ { x } ] }',
    '{ ...x }',
    '[ ...x ]',
    '...[ x ]',
    'y, { x }',
    '{ x }, y',
    // With a default value, the parameters get a scope of their own.
    '{ x = 1 }',
    '{ x } = {}',
    '{ x }, y = () => x',
];
const functions = [
    (list, body) => `(function (${list}) { ${body} });`,
    (list, body) => `(function* (${list}) { ${body} });`,
    (list, body) => `(async function (${list}) { ${body} });`,
    (list, body) => `((${list}) => { ${body} });`,
    (list, body) => `(async (${list}) => { ${body} });`,
    (list, body) => `({ method(${list}) { ${body} } });`,
    (list, body) => `(class { constructor(${list}) { ${body} } });`,
];

for (const list of parameters) {
    for (const fn of functions) {
        for (const lexical of [ 'let x;', 'const x = 1;', 'class x {}', 'let { x } = {};', 'using x = null;' ]) {
            const source = fn(list, lexical);

            assert.throws(() => parses(source), SyntaxError, source);
            assert.throws(() => parsesInModule(source), SyntaxError, `module: ${source}`);
        }

        for (const body of [
            'var x;',
            'function x() {}',
            '{ let x; }',
            '{ function x() {} }',
            'for (let x of []);',
            '(() => { let x; });',
            'let z;',
        ]) {
            parses(fn(list, body));
            parsesInModule(fn(list, body));
        }
    }
}

// These names are not bound by the parameters.
parses('(function ({ x: y }) { let x; });');
parses('(function ({ y = x => x }) { let x; });');
parses('(function ({ y } = class x {}) { let x; });');
