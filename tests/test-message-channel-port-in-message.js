import assert from 'neko:assert';

// A port in the transfer list can also be in the message. The receiver finds the
// same object there and in event.ports.

const outer = new MessageChannel();
const inner = new MessageChannel();

function nextMessage(port) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 30000);

        port.onmessage = e => {
            clearTimeout(timer);
            resolve(e);
        };
    });
}

const received = nextMessage(outer.port2);

outer.port1.postMessage({ p: inner.port2 }, [ inner.port2 ]);

const { data, ports } = await received;

assert.eq(ports.length, 1, 'one port transferred');
assert.ok(data.p instanceof MessagePort, 'the message contains a MessagePort');
assert.ok(data.p === ports[0], 'it is the one in event.ports');
assert.throws(() => inner.port2.postMessage('x'), Error, 'the port is detached on this side');

const reply = nextMessage(inner.port1);

data.p.postMessage('hello');
assert.eq((await reply).data, 'hello', 'the port works');

// The port can be the whole message.
const whole = nextMessage(outer.port2);

outer.port1.postMessage(data.p, { transfer: [ data.p ] });

const second = await whole;

assert.ok(second.data === second.ports[0], 'the port is the message');

const secondReply = nextMessage(inner.port1);

second.data.postMessage('again');
assert.eq((await secondReply).data, 'again', 'the port still works');

second.data.close();
inner.port1.close();
outer.port1.close();
outer.port2.close();
