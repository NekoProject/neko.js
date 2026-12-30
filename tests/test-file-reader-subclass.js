import assert from 'neko:assert';

// FileReader reads the bytes of the Blob itself, whatever a subclass says about them.

const other = () => new Blob([ 'other' ]).stream();

class LargerSize extends Blob {
    get size() {
        return 6;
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

function read(method, blob) {
    const { promise, resolve } = Promise.withResolvers();
    const reader = new FileReader();
    const events = [];

    for (const type of [ 'loadstart', 'progress', 'load', 'error', 'loadend' ]) {
        reader.addEventListener(type, ({ loaded, total }) => events.push([ type, loaded, total ]));
    }

    reader.addEventListener('loadend', () => resolve({ result: reader.result, events }));
    reader[method](blob);

    return promise;
}

const blobs = [ LargerSize, SmallerSize, OtherStream, OtherSizeAndStream, OtherFile ]
    .map(Class => [ Class.name, new Class([ 'abc' ]) ]);

for (const [ name, blob ] of [ ...blobs, [ 'own properties', withOwnProperties ] ]) {
    const { result, events } = await read('readAsText', blob);

    assert.eq(result, 'abc', `${name}: readAsText()`);
    assert.eq(events, [
        [ 'loadstart', 0, 3 ],
        [ 'progress', 3, 3 ],
        [ 'load', 3, 3 ],
        [ 'loadend', 3, 3 ],
    ], `${name}: events`);

    const { result: buffer } = await read('readAsArrayBuffer', blob);

    assert.eq([ ...new Uint8Array(buffer) ], [ 0x61, 0x62, 0x63 ], `${name}: readAsArrayBuffer()`);

    const { result: url } = await read('readAsDataURL', blob);

    assert.eq(url, 'data:application/octet-stream;base64,YWJj', `${name}: readAsDataURL()`);
}

// Something that only looks like a Blob is refused at once.
const reader = new FileReader();

for (const method of [ 'readAsText', 'readAsArrayBuffer', 'readAsDataURL' ]) {
    assert.throws(() => reader[method]({ size: 5, stream: other }), TypeError, `${method}() of another object`);
    assert.eq(reader.readyState, FileReader.EMPTY, `${method}() of another object: state`);
}
