import assert from 'neko:assert';

const encoder = new TextEncoder();
const parses = source => new Function(source);
const parsesInModule = source => neko.engine.compile(encoder.encode(source), 'module.js');

for (const parameter of [
    'x = 1',
    '{ x } = {}',
    '{ x } = { x: 1 }',
    '{ x = 1 } = {}',
    '{ x }\n= {}',
    '{} = {}',
    '[ x ] = []',
    '[ x = 1 ] = []',
    '[] = []',
    '{ a: { x } = {} } = {}',
]) {
    for (const source of [
        `try {} catch (${parameter}) {}`,
        `try {} catch (${parameter}) {} finally {}`,
        `(async () => { try {} catch (${parameter}) {} });`,
        `try {} catch ({ y = () => { try {} catch (${parameter}) {} } }) {}`,
    ]) {
        assert.throws(() => parses(source), SyntaxError, source);
        assert.throws(() => parsesInModule(source), SyntaxError, `module: ${source}`);
    }
}

// Default values inside of the pattern are allowed.
const caught = (parameter, value) =>
    new Function('value', `try { throw value; } catch (${parameter}) { return x; }`)(value);

for (const [ parameter, value, expected ] of [
    [ '{ x = 1 }', {}, 1 ],
    [ '{ x = 1 }', { x: 2 }, 2 ],
    [ '[ x = 1 ]', [], 1 ],
    [ '[ x = 1 ]', [ 2 ], 2 ],
    [ '{ a: x = 1 }', {}, 1 ],
    [ '{ a: { x } = { x: 1 } }', {}, 1 ],
    [ '{ a: { x } = { x: 1 } }', { a: { x: 2 } }, 2 ],
    [ '[ [ x ] = [ 1 ] ]', [], 1 ],
    [ '{ y: { x = 1 } = {} }', {}, 1 ],
    [ '{ x = ({ y } = {}, 1) }', {}, 1 ],
]) {
    parsesInModule(`try {} catch (${parameter}) {}`);
    assert.equal(caught(parameter, value), expected, parameter);
}

assert.throws(() => caught('{ x }', undefined), TypeError);
assert.throws(() => caught('[ x ]', undefined), TypeError);
