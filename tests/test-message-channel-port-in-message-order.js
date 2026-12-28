import assert from 'neko:assert';

// Every port in the message is the right one of event.ports, wherever it is and
// whatever else the message contains.

const outer = new MessageChannel();
const channels = Array.from({ length: 4 }, () => new MessageChannel());
const [ a, b, c, d ] = channels.map(({ port2 }) => port2);
const buffer = new Uint8Array([ 1, 2, 3 ]).buffer;
const shared = { n: 1 };
const message = {
    list: [ c, shared, a, a ],
    map: new Map([ [ b, c ] ]),
    set: new Set([ b ]),
    shared,
    buffer,
};

message.self = message;

const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e);
    };
});

// d is only in the transfer list.
outer.port1.postMessage(message, [ a, buffer, d, b, c ]);

const { data, ports } = await received;
const [ a2, d2, b2, c2 ] = ports;

assert.eq(ports.length, 4, 'all ports transferred');
assert.ok(data.list[0] === c2, 'in an array');
assert.ok(data.list[2] === a2 && data.list[3] === a2, 'twice in an array');
assert.ok(data.map.get(b2) === c2, 'as key and value of a Map');
assert.ok(data.set.has(b2), 'in a Set');
assert.ok(data.list[1] === data.shared && data.shared.n === 1, 'other repeated objects stay the same object');
assert.ok(data.self === data, 'cycles stay intact');
assert.eq(new Uint8Array(data.buffer).join(), '1,2,3', 'the buffer arrived');
assert.eq(buffer.byteLength, 0, 'the buffer is detached on this side');

// The order of event.ports is that of the transfer list.
for (const [ port, channel ] of [ [ a2, 0 ], [ b2, 1 ], [ c2, 2 ], [ d2, 3 ] ]) {
    const reply = new Promise(resolve => {
        channels[channel].port1.onmessage = e => resolve(e.data);
    });

    port.postMessage(channel);
    assert.eq(await reply, channel, `port ${channel} is connected to its own channel`);
}

for (const port of ports) {
    port.close();
}

for (const { port1 } of channels) {
    port1.close();
}

outer.port1.close();
outer.port2.close();
