import assert from 'neko:assert';

const run = body => new Function(body)();

for (const assign of [
    'x = 3;',
    'x += 3;',
    'x++;',
    '[ x ] = [ 3 ];',
    '({ x } = { x: 3 });',
    'for (x of [ 3 ]);',
    '(() => { x = 3; })();',
    'eval("x = 3");',
    'eval("(() => { x = 3; })()");',
    '(() => { eval("x = 3"); })();',
    '[ ...(function* () { x = 3; })() ];',
    'with ({}) { x = 3; }',
    'with ({}) { [ x ] = [ 3 ]; }',
    'with ({}) { (() => { x = 3; })(); }',
]) {
    for (const declaration of [ 'const x = 8;', 'const { x } = { x: 8 };', 'let x = 8;', 'class x {}' ]) {
        const source = `${assign} ${declaration}`;

        assert.throws(() => run(source), ReferenceError, source);
    }

    assert.throws(() => run(`const x = 8; ${assign}`), TypeError, `after the declaration: ${assign}`);
}

for (const source of [
    'const x = x = 3;',
    'const [ x = (x = 3) ] = [];',
    'for (const x of (x = 3, [])) {}',
    'switch (1) { case 0: const x = 1; case 1: x = 3; }',
    'class x extends (x = Object) {}',
    'class x { [x = 3]() {} }',
]) {
    assert.throws(() => run(source), ReferenceError, source);
}

for (const source of [
    'for (const x of [ 1 ]) x = 3;',
    'class x { static { x = 3; } }',
]) {
    assert.throws(() => run(source), TypeError, source);
}

// The value is evaluated before the variable is looked at.
const { promise, resolve } = Promise.withResolvers();
const assigned = assignLater();
const later = 8;

async function assignLater() {
    later = await promise;
}

resolve(3);
assert.eq((await assigned.catch(e => e)).name, 'TypeError');
assert.eq(later, 8);

assert.throws(() => {
    module = 3;
}, ReferenceError, 'a variable of a module');

const module = 8;

assert.throws(() => {
    module = 3;
}, TypeError, 'a variable of a module, after the declaration');
