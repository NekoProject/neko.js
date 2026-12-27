import assert from 'neko:assert';

// A {once} listener runs once, also when an earlier listener removes itself in the same dispatch.
const target = new EventTarget();
let calls = 0;

target.addEventListener('x', function first() {
    target.removeEventListener('x', first);
});
target.addEventListener('x', () => calls++, { once: true });

target.dispatchEvent(new Event('x'));
assert.eq(calls, 1, 'called in the first dispatch');
target.dispatchEvent(new Event('x'));
assert.eq(calls, 1, 'not called again');

// The same with more listeners around, of which some stay.
const log = [];
const others = new EventTarget();
const add = (name, options, action) => others.addEventListener('x', function listener() {
    log.push(name);
    action?.(listener);
}, options);

add('a');
add('b', {}, listener => others.removeEventListener('x', listener));
add('c', { once: true });
add('d', { once: true });
add('e');
others.dispatchEvent(new Event('x'));
log.push('|');
others.dispatchEvent(new Event('x'));
assert.eq(log.join(''), 'abcde|ae', 'only the lasting listeners are called again');
