import assert from 'neko:assert';

const encoder = new TextEncoder();
const parses = source => new Function(source);
const parsesInModule = source => neko.engine.compile(encoder.encode(source), 'module.js');
const catches = (parameter, body) => `try {} catch (${parameter}) { ${body} }`;

const parameters = [
    'x',
    '{ x }',
    '[ x ]',
    '{ a: x }',
    '{ a: [ { x } ] }',
    '{ ...x }',
    '[ ...x ]',
    '{ x = 1 }',
    '{ y, x }',
    // A class opens scopes in the pattern.
    '{ x, y = class {} }',
    '{ x, y = class x {} }',
    '{ x, y = class extends (class x {}) {} }',
    '{ y = class x {}, x }',
];

for (const parameter of parameters) {
    for (const declaration of [
        'let x;',
        'const x = 1;',
        'class x {}',
        'let { x } = {};',
        'using x = null;',
        'function x() {}',
        'async function x() {}',
        'function* x() {}',
        'let z; { let x; } let x;',
    ]) {
        const source = catches(parameter, declaration);

        assert.throws(() => parses(source), SyntaxError, source);
        assert.throws(() => parsesInModule(source), SyntaxError, `module: ${source}`);
    }

    for (const body of [
        '',
        'x = 1;',
        '{ let x; }',
        '{ function x() {} }',
        'for (let x of []);',
        'switch (0) { case 0: let x; }',
        '(() => { let x; });',
        'try {} catch ({ x }) {}',
        'try {} catch { let x; }',
        'let z;',
    ]) {
        parses(catches(parameter, body));
        parsesInModule(catches(parameter, body));
    }

    // The parameter does not exist outside of the block.
    parses(`${catches(parameter, '')} let x;`);
    parses(`${catches(parameter, '')} finally { let x; }`);
}

// These names are not bound by the parameter.
for (const parameter of [
    '{ x: y }',
    '{ y = x => x }',
    '{ y = class x {} }',
    '{ y = class extends (class x {}) {} }',
]) {
    parses(catches(parameter, 'let x;'));
    parsesInModule(catches(parameter, 'let x;'));
}
