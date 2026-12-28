import assert from 'neko:assert';

// A FileReader does one read at a time, and a call that throws leaves it as it was.

const reader = new FileReader();
const { promise, resolve } = Promise.withResolvers();

assert.throws(() => reader.readAsText('not a Blob'), TypeError, 'not a Blob');
assert.eq(reader.readyState, FileReader.EMPTY, 'not a Blob: state');

reader.onload = () => resolve(reader.result);
reader.readAsText(new Blob([ 'first' ]));

try {
    reader.readAsArrayBuffer(new Blob([ 'second' ]));
    assert.fail('second read should throw');
} catch (error) {
    assert.eq(error.name, 'InvalidStateError', 'second read');
}

assert.eq(await promise, 'first', 'the first read goes on');
