import assert from 'neko:assert';

// Creating the received ports runs the constructor of the parent class, which a
// program can replace. If that closes the receiving port, the message still arrives.

const outer = new MessageChannel();
const inner = new MessageChannel();
const parent = Object.getPrototypeOf(MessagePort);
let calls = 0;

const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e);
    };
});

outer.port1.postMessage({ p: inner.port1 }, [ inner.port1 ]);

Object.setPrototypeOf(MessagePort, new Proxy(parent, {
    construct(target, args, newTarget) {
        calls++;
        outer.port2.close();

        return Reflect.construct(target, args, newTarget);
    }
}));

const { data, ports } = await received;

Object.setPrototypeOf(MessagePort, parent);

assert.eq(calls, 1, 'the receiving port was closed while the message was received');
assert.ok(data.p === ports[0], 'the message arrived with its port');

data.p.close();
inner.port2.close();
outer.port1.close();
