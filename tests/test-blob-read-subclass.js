import assert from 'neko:assert';

// text(), bytes() and arrayBuffer() read the bytes of the Blob itself, whatever a subclass
// says about them.

const other = () => new Blob([ 'other' ]).stream();

class LargerSize extends Blob {
    get size() {
        return 100;
    }
}

class SmallerSize extends Blob {
    get size() {
        return 1;
    }
}

class OtherStream extends Blob {
    stream() {
        return other();
    }
}

class OtherSizeAndStream extends Blob {
    get size() {
        return 5;
    }
    stream() {
        return other();
    }
}

class OtherFile extends File {
    constructor(parts) {
        super(parts, 'name');
    }
    get size() {
        return 5;
    }
    stream() {
        return other();
    }
}

const withOwnProperties = new Blob([ 'abc' ]);

Object.defineProperty(withOwnProperties, 'size', { value: 5 });
withOwnProperties.stream = other;

const blobs = [ LargerSize, SmallerSize, OtherStream, OtherSizeAndStream, OtherFile ]
    .map(Class => [ Class.name, new Class([ 'abc' ]) ]);

for (const [ name, blob ] of [ ...blobs, [ 'own properties', withOwnProperties ] ]) {
    assert.eq(await blob.text(), 'abc', `${name}: text()`);
    assert.eq([ ...await blob.bytes() ], [ 0x61, 0x62, 0x63 ], `${name}: bytes()`);
    assert.eq([ ...new Uint8Array(await blob.arrayBuffer()) ], [ 0x61, 0x62, 0x63 ], `${name}: arrayBuffer()`);
}

// Something that only looks like a Blob is refused, with a rejection.
const lookalike = { size: 5, stream: other };

for (const method of [ 'text', 'bytes', 'arrayBuffer' ]) {
    const error = await Blob.prototype[method].call(lookalike).then(() => undefined, reason => reason);

    assert.ok(error instanceof TypeError, `${method}() of another object`);
}
