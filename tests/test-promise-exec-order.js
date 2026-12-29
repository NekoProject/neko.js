import assert from 'tjs:assert';

// Test 1: dispatchEvent() returns before the microtasks of its listeners run, as in browsers
// and Node.js.
const order = [];
const target = new EventTarget();

target.addEventListener('test', () => {
    order.push(1);
    Promise.resolve().then(() => order.push(4));
});
target.addEventListener('test', () => {
    order.push(2);
    Promise.resolve().then(() => order.push(5));
});

target.dispatchEvent(new Event('test'));
order.push(3);
await null;

assert.eq(order.join(','), '1,2,3,4,5');

// Test 2: Microtasks from setTimeout callbacks run before the next timer.
const timerOrder = [];

await new Promise(resolve => {
    setTimeout(() => {
        timerOrder.push('a');
        Promise.resolve().then(() => timerOrder.push('b'));
    }, 0);
    setTimeout(() => {
        timerOrder.push('c');
        Promise.resolve().then(() => {
            timerOrder.push('d');
            resolve();
        });
    }, 0);
});

assert.eq(timerOrder.join(','), 'a,b,c,d', 'microtasks drain between timers');
