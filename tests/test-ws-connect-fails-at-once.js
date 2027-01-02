// The system itself refuses a TCP connection to the broadcast address, at once. The error event has the reason of that
// too; its message was empty.
import assert from 'neko:assert';

const ws = new WebSocket('ws://255.255.255.255/');
const events = [];

ws.onerror = ({ message }) => events.push(`error ${message}`);

const { code } = await new Promise(resolve => {
    ws.onclose = resolve;
});

assert.eq(events.length, 1, 'one error event');
assert.ok(/^error conn fail: [A-Z]+: 255\.255\.255\.255:80$/.test(events[0]), `with the reason: ${events[0]}`);
assert.eq(code, 1006, 'the code of the close event');
