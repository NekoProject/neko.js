import assert from 'neko:assert';

// CustomEvent.detail is the value it was given, not a boolean made from it.
const detail = { id: 9 };

assert.ok(new CustomEvent('x', { detail }).detail === detail, 'an object keeps its identity');

for (const value of [ 0, '', false, NaN, 'text', Symbol.iterator, null ]) {
    assert.ok(Object.is(new CustomEvent('x', { detail: value }).detail, value), `${String(value)} is kept`);
}

for (const args of [ [], [ undefined ], [ null ], [ {} ], [ { detail: undefined } ] ]) {
    assert.ok(new CustomEvent('x', ...args).detail === null, 'the default is null');
}

// The value is read when the event is created, so one init object can be used for many events.
const init = { detail: 1, cancelable: true };
const first = new CustomEvent('x', init);

init.detail = 2;

assert.eq([ first.detail, new CustomEvent('x', init).detail ], [ 1, 2 ], 'a later change to init is not seen');
assert.ok(first.cancelable, 'the other members of init still work');

let received;
const target = new EventTarget();

target.addEventListener('x', e => {
    received = e.detail;
});
target.dispatchEvent(new CustomEvent('x', { detail }));
assert.ok(received === detail, 'a listener gets the same object');
