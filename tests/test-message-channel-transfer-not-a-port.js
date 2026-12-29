import assert from 'neko:assert';

// As in Node.js, postMessage() refuses an object that only looks like a MessagePort in the
// transfer list with the same error as any other object that is not transferable.

const { port1, port2 } = new MessageChannel();
const other = new MessageChannel();
const revocable = Proxy.revocable(other.port1, {});
const trap = () => {
    throw new RangeError('must not run');
};

revocable.revoke();

const cases = {
    'a Proxy': new Proxy(other.port1, {}),
    'a Proxy with a trap': new Proxy(other.port1, { getPrototypeOf: trap }),
    'a revoked Proxy': revocable.proxy,
    'an object that inherits from a port': Object.create(other.port1),
    'an object that inherits from the class': Object.create(MessagePort.prototype),
};

for (const [ name, object ] of Object.entries(cases)) {
    const buffer = new ArrayBuffer(4);

    assert.throws(() => port1.postMessage(null, [ buffer, object ]), { name: 'DataCloneError' }, name);
    assert.eq(buffer.byteLength, 4, `${name}: the buffer is not detached`);
}

for (const port of [ port1, port2, other.port1, other.port2 ]) {
    port.close();
}
