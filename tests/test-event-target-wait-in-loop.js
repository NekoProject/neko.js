import assert from 'neko:assert';

// Two tasks which each wait for the next event in a loop. Promise reactions run after
// every listener, so both add their next listener while the event is still dispatched.
const target = new EventTarget();
let turns = 0;

async function waitInLoop() {
    while (turns < 100) {
        await new Promise(resolve => target.addEventListener('x', resolve, { once: true }));
        turns++;
    }
}

waitInLoop();
waitInLoop();

for (let events = 1; events <= 3; events++) {
    target.dispatchEvent(new Event('x'));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.eq(turns, 2 * events, 'every event wakes each task once');
}
