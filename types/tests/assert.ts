import assert from 'neko:assert';
import tjsAssert from 'tjs:assert';

const nothing: void[] = [
    assert.equal({ a: 1 }, { a: 1 }),
    assert.notEqual(1, 2, 'different'),
    assert.is(1, 1),
    assert.isNot(1, 2),
    assert.ok(true),
    assert.notOk(0, 'falsy'),
    assert.throws(() => { throw new Error('boom'); }),
    assert.throws(() => { throw new Error('boom'); }, 'throws'),
    assert.throws(() => { throw new Error('boom'); }, /boom/, 'throws'),
    assert.doesNotThrow(() => {}),
];

// Compiles only if the compiler knows that nothing follows fail().
function parse(text: string): number {
    if (text === '1') {
        return 1;
    }
    assert.fail(`unexpected ${text}`);
}

// @ts-expect-error
assert.eq(1, 1).pass;
// @ts-expect-error
assert.is(1, 1).actual;
// @ts-expect-error
assert.ok(true).pass;
// @ts-expect-error
assert.falsy(0).pass;
// @ts-expect-error
assert.throws(() => { throw new Error('boom'); }, /boom/).pass;
// @ts-expect-error
assert.doesNotThrow(() => {}).pass;
// @ts-expect-error
tjsAssert.eq(1, 1).pass;
// @ts-expect-error
if (assert.ok(true)) parse('1');
