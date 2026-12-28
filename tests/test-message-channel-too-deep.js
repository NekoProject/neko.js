import assert from 'neko:assert';

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const { port1, port2 } = new MessageChannel();
const channel = new BroadcastChannel('too-deep');
const kinds = {
    object: value => ({ value }),
    array: value => [ value ],
    Map: value => new Map([ [ 1, value ] ]),
};

try {
    for (const [ kind, wrap ] of Object.entries(kinds)) {
        let nested = 1;

        for (let i = 0; i < 50000; i++) {
            nested = wrap(nested);
        }

        assert.throws(() => port1.postMessage(nested), { name: 'RangeError' }, `MessagePort: ${kind}`);
        assert.throws(() => channel.postMessage(nested), { name: 'RangeError' }, `BroadcastChannel: ${kind}`);
    }
} finally {
    port1.close();
    port2.close();
    channel.close();
}
