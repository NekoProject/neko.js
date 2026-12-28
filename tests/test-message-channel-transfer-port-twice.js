import assert from 'neko:assert';

// The native code finds a port that is listed twice, even if the program replaced what
// the JS code looks for it with. Transferring the port twice would crash.

const outer = new MessageChannel();
const inner = new MessageChannel();
const { has } = Set.prototype;

outer.port2.onmessage = () => assert.fail('nothing should arrive');

let error;

Set.prototype.has = () => false;

try {
    outer.port1.postMessage('x', [ inner.port1, inner.port1 ]);
} catch (e) {
    error = e;
} finally {
    Set.prototype.has = has;
}

assert.eq(error?.name, 'DataCloneError', 'throws a DataCloneError');

const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    inner.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
});

inner.port1.postMessage('still works');
assert.eq(await received, 'still works', 'the port is not transferred');

// Listing it once works after that.
outer.port2.onmessage = null;

const second = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e.ports);
    };
});

outer.port1.postMessage('x', [ inner.port1 ]);

const [ port ] = await second;

assert.ok(port instanceof MessagePort, 'the port can still be transferred');

port.close();
inner.port2.close();
outer.port1.close();
outer.port2.close();
