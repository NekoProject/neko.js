import assert from 'neko:assert';

// If one object of the list can't be transferred, nothing is.

function assertRefused(what, makeTransfer, makeValue = () => 1) {
    const stream = new ReadableStream();
    const buffer = new ArrayBuffer(8);
    const transfer = makeTransfer();
    const list = [ stream, buffer, ...transfer ];

    assert.throws(
        () => structuredClone(makeValue(...transfer), { transfer: list }), { name: 'DataCloneError' }, what);
    assert.ok(!stream.locked, `${what}: the other stream is not locked`);
    assert.eq(buffer.byteLength, 8, `${what}: the buffer is not detached`);
}

const makers = {
    ReadableStream: () => new ReadableStream(),
    WritableStream: () => new WritableStream(),
    TransformStream: () => new TransformStream()
};

for (const [ name, make ] of Object.entries(makers)) {
    assertRefused(`${name} listed twice`, () => {
        const stream = make();

        return [ stream, stream ];
    });
    assertRefused(`Proxy of a ${name}`, () => [ new Proxy(make(), {}) ]);
    assertRefused(`object that inherits from a ${name}`, () => [ Object.create(make()) ]);
    assertRefused(`function next to a ${name}`, () => [ make() ], stream => [ stream, () => {} ]);
    assertRefused(`transferred ${name}`, () => {
        const stream = make();

        structuredClone(stream, { transfer: [ stream ] });

        return [ stream ];
    });
}

function locked(stream, side) {
    (side ?? stream)[side instanceof WritableStream || stream instanceof WritableStream ? 'getWriter' : 'getReader']();

    return [ stream ];
}

assertRefused('locked ReadableStream', () => locked(new ReadableStream()));
assertRefused('locked WritableStream', () => locked(new WritableStream()));
assertRefused('TransformStream with a locked readable', () => {
    const stream = new TransformStream();

    return locked(stream, stream.readable);
});
assertRefused('TransformStream with a locked writable', () => {
    const stream = new TransformStream();

    return locked(stream, stream.writable);
});

for (const side of [ 'readable', 'writable' ]) {
    assertRefused(`TransformStream and its ${side}`, () => {
        const stream = new TransformStream();

        return [ stream, stream[side] ];
    });
    assertRefused(`${side} of a TransformStream and the TransformStream`, () => {
        const stream = new TransformStream();

        return [ stream[side], stream ];
    });
}

assertRefused('stream that a getter of the message locks', () => [ new ReadableStream() ], stream => {
    return {
        stream,
        get locks() {
            return typeof stream.getReader();
        }
    };
});

// The one that was not locked is refused together with the locked one, and still works.
const source = ReadableStream.from([ 'a' ]);

assert.throws(() => structuredClone(1, { transfer: [ source, ...locked(new WritableStream()) ] }));
assert.deepEqual(await Array.fromAsync(source), [ 'a' ]);
