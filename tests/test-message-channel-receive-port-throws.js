import assert from 'neko:assert';

// If one of the received ports can't be created, the message can't be read: the
// receiver gets a messageerror event without ports.

const outer = new MessageChannel();
const channels = [ new MessageChannel(), new MessageChannel() ];
const parent = Object.getPrototypeOf(MessagePort);
let calls = 0;

const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = () => reject(new Error('the message should not arrive'));

    outer.port2.onmessageerror = e => {
        clearTimeout(timer);
        resolve(e);
    };
});

const transfer = channels.map(({ port1 }) => port1);

outer.port1.postMessage({ transfer }, transfer);

Object.setPrototypeOf(MessagePort, new Proxy(parent, {
    construct(target, args, newTarget) {
        if (++calls === 2) {
            throw new Error('no second port');
        }

        return Reflect.construct(target, args, newTarget);
    }
}));

const { data, ports } = await received;

Object.setPrototypeOf(MessagePort, parent);

assert.eq(calls, 2, 'the second port could not be created');
assert.eq(data, null, 'no data');
assert.eq(ports.length, 0, 'no ports');

// The next message is not affected.
const next = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    outer.port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
});

outer.port1.postMessage('next');
assert.eq(await next, 'next', 'the receiving port still works');

for (const { port2 } of channels) {
    port2.close();
}

outer.port1.close();
outer.port2.close();
