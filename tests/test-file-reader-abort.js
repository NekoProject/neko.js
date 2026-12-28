import assert from 'neko:assert';

// FileReader.abort() before, during and after a read.

const types = [ 'loadstart', 'progress', 'abort', 'error', 'load', 'loadend' ];
const blob = new Blob([ new Uint8Array(200_000) ]);

function logEvents(reader) {
    const log = [];

    for (const type of types) {
        reader.addEventListener(type, () => log.push(type));
    }

    return log;
}

function readToEnd(reader) {
    const { promise, resolve } = Promise.withResolvers();

    reader.addEventListener('loadend', resolve, { once: true });
    reader.readAsArrayBuffer(blob);

    return promise;
}

{
    const reader = new FileReader();
    const log = logEvents(reader);

    reader.abort();
    assert.eq(reader.readyState, FileReader.EMPTY, 'without a read: state');
    assert.eq(log, [], 'without a read: no events');
}

{
    const reader = new FileReader();
    const log = logEvents(reader);

    reader.readAsArrayBuffer(blob);
    reader.abort();
    assert.eq(log, [ 'abort', 'loadend' ], 'at once: events');
    assert.eq(reader.readyState, FileReader.DONE, 'at once: state');
    assert.eq(reader.result, null, 'at once: result');

    // Takes longer than what was left of the aborted read.
    await readToEnd(new FileReader());
    assert.eq(log, [ 'abort', 'loadend' ], 'at once: no events later');
}

for (const type of [ 'loadstart', 'progress' ]) {
    const reader = new FileReader();
    const log = logEvents(reader);

    reader.addEventListener(type, () => reader.abort());
    await readToEnd(reader);
    await readToEnd(new FileReader());

    const before = type === 'loadstart' ? [ 'loadstart' ] : [ 'loadstart', 'progress' ];

    assert.eq(log, [ ...before, 'abort', 'loadend' ], `in ${type}: events`);
    assert.eq(reader.result, null, `in ${type}: result`);
    assert.eq(reader.error, null, `in ${type}: error`);
}

{
    const reader = new FileReader();
    const log = logEvents(reader);

    reader.addEventListener('progress', () => reader.abort(), { once: true });
    reader.addEventListener('abort', () => reader.readAsText(new Blob([ 'next' ])));
    await readToEnd(reader);
    await readToEnd(new FileReader());

    assert.eq(log, [
        'loadstart', 'progress', 'abort',
        'loadstart', 'progress', 'load', 'loadend',
    ], 'a read from the abort listener: events');
    assert.eq(reader.result, 'next', 'a read from the abort listener: result');

    reader.abort();
    assert.eq(reader.result, null, 'after a read: result');
    assert.eq(log.length, 7, 'after a read: no events');
}
