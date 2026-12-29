import assert from 'tjs:assert';

const encoder = new TextEncoder();

// Test 1: stdout writer can be reused after close + releaseLock.
for (const label of [ 'first', 'second', 'third' ]) {
    assert.eq(tjs.stdout.locked, false, `stdout should not be locked before ${label} iteration`);

    const writer = tjs.stdout.getWriter();
    assert.eq(tjs.stdout.locked, true, 'stdout should be locked after getWriter');

    await writer.write(encoder.encode(`${label}\n`));
    await writer.close();
    await writer.closed;
    writer.releaseLock();

    assert.eq(tjs.stdout.locked, false, `stdout should not be locked after ${label} releaseLock`);
}

// Test 2: stderr writer can be reused after close + releaseLock.
for (const label of [ 'first', 'second' ]) {
    const writer = tjs.stderr.getWriter();
    await writer.write(encoder.encode(`stderr ${label}\n`));
    await writer.close();
    await writer.closed;
    writer.releaseLock();

    assert.eq(tjs.stderr.locked, false, `stderr should not be locked after ${label} releaseLock`);
}
