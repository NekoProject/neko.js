import assert from 'neko:assert';

// Changing a pair that an iterator returned must not change the form.

const file = new File([ 'data' ], 'f.txt');

for (const [ message, getPairs ] of [
    [ 'entries()', form => [ ...form.entries() ] ],
    [ 'the form itself', form => [ ...form ] ],
]) {
    const form = new FormData();

    form.append('a', 'one');
    form.append('f', file);

    const pairs = getPairs(form);

    assert.deepEqual(pairs.map(([ name ]) => name), [ 'a', 'f' ], `${message}: names`);
    assert.eq(pairs[1][1], form.get('f'), `${message}: the file is the same object`);

    for (const pair of pairs) {
        pair[0] = 'b';
        pair[1] = 'two';
        pair.length = 0;
    }

    assert.eq(form.get('a'), 'one', `${message}: value is unchanged`);
    assert.eq(form.get('f'), file, `${message}: file is unchanged`);
    assert.eq(form.has('b'), false, `${message}: name is unchanged`);
    assert.deepEqual([ ...form.keys() ], [ 'a', 'f' ], `${message}: keys are unchanged`);
}
