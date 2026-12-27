import assert from 'neko:assert';

// dispatchEvent() returns false for a canceled event, whether there are listeners or not.
const canceled = new Event('x', { cancelable: true });

canceled.preventDefault();
assert.eq(new EventTarget().dispatchEvent(canceled), false, 'no listeners');

const target = new EventTarget();

target.addEventListener('x', () => {});
assert.eq(target.dispatchEvent(canceled), false, 'a listener');
assert.eq(new EventTarget().dispatchEvent(new Event('x', { cancelable: true })), true, 'not canceled');

// Bubbling by hand: the child cancels the event, the parent has no listener.
const child = new EventTarget();
const parent = new EventTarget();
const event = new Event('x', { cancelable: true });

child.addEventListener('x', e => e.preventDefault());
assert.eq(child.dispatchEvent(event), false, 'the child cancels it');
assert.eq(parent.dispatchEvent(event), false, 'it stays canceled at the parent');
