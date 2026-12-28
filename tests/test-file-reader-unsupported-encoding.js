import assert from 'neko:assert';

// Text in an encoding that TextDecoder does not know ends in an error event.

for (const blob of [ new Blob([]), new Blob([ new Uint8Array([ 0xd6, 0xd0 ]) ]) ]) {
    const reader = new FileReader();
    const log = [];
    const { promise, resolve } = Promise.withResolvers();

    for (const type of [ 'load', 'error', 'loadend' ]) {
        reader.addEventListener(type, () => log.push(type));
    }

    reader.addEventListener('loadend', resolve);
    reader.readAsText(blob, 'gbk');
    await promise;

    assert.eq(log, [ 'error', 'loadend' ], 'events');
    assert.eq(reader.readyState, FileReader.DONE, 'state');
    assert.eq(reader.result, null, 'result');
    assert.ok(reader.error instanceof RangeError, 'error');

    // The next read starts afresh.
    reader.readAsText(new Blob([ 'a' ]));
    assert.eq(reader.error, null, 'error is reset');
    reader.abort();
}
