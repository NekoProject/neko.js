import assert from 'neko:assert';

// A program that appended many pieces to a Blob can copy it.

// Too many objects for a build that collects garbage before it allocates one.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const COUNT = 5000;
let blob = new Blob([ 'a' ]);

for (let i = 0; i < COUNT; i++) {
    blob = new Blob([ blob, 'b' ]);
}

const expected = `a${'b'.repeat(COUNT)}`;

assert.eq(await structuredClone(blob).text(), expected, 'structuredClone()');

const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});

port1.postMessage(blob);
assert.eq(await (await received).text(), expected, 'postMessage()');
port1.close();
port2.close();
