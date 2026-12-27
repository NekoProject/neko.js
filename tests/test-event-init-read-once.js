import assert from 'neko:assert';

// An event reads its init object when it is created. Changing the object afterwards,
// for the next event, does not change the events there are.
const flags = [ 'bubbles', 'cancelable', 'composed' ];
const init = { bubbles: true, cancelable: true, composed: true };
const event = new Event('x', init);

for (const flag of flags) {
    init[flag] = false;
}

assert.eq(flags.map(flag => event[flag]), [ true, true, true ], 'the first event keeps its flags');
event.preventDefault();
assert.eq(event.defaultPrevented, true, 'it can still be canceled');
assert.eq(flags.map(flag => new Event('x', init)[flag]), [ false, false, false ], 'the next event has the new ones');

// null stands for no init object.
for (const Type of [ Event, CustomEvent ]) {
    const plain = new Type('x', null);

    plain.preventDefault();
    assert.eq(plain.defaultPrevented, false, `${Type.name} without init cannot be canceled`);
    assert.eq(flags.map(flag => plain[flag]), [ false, false, false ], `${Type.name} without init has no flags`);
}
