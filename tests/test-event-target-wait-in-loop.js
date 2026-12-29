import assert from 'neko:assert';

// Two tasks which each wait for the next event in a loop. Promise reactions run after every
// listener of a message, so both add their next listener while the event is still dispatched.
const { port1, port2: target } = new MessageChannel();
let turns = 0;

async function waitInLoop() {
    while (turns < 100) {
        await new Promise(resolve => target.addEventListener('message', resolve, { once: true }));
        turns++;
    }
}

waitInLoop();
waitInLoop();
target.start();

for (let events = 1; events <= 3; events++) {
    port1.postMessage(events);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.eq(turns, 2 * events, 'every event wakes each task once');
}

port1.close();
