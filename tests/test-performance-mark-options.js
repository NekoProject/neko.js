import assert from 'neko:assert';

const detail = { x: 1 };
const mark = performance.mark('a', { startTime: 5, detail });

detail.x = 2;
assert.eq(mark.startTime, 5, 'startTime is used');
assert.deepEqual(mark.detail, { x: 1 }, 'detail is a copy');
assert.eq(performance.getEntriesByName('a')[0].startTime, 5, 'startTime is recorded');
assert.eq(performance.measure('m', 'a').startTime, 5, 'a measure starts at the startTime of the mark');

assert.eq(performance.mark('zero', { startTime: 0 }).startTime, 0, 'startTime can be 0');
assert.eq(performance.mark('falsy', { detail: 0 }).detail, 0, 'detail can be 0');

for (const options of [ undefined, null, {}, { startTime: undefined, detail: undefined } ]) {
    const before = performance.now();
    const { startTime, detail } = performance.mark('now', options);

    assert.ok(startTime >= before && startTime <= performance.now(), 'startTime is the current time by default');
    assert.eq(detail, null, 'detail is null by default');
}

for (const options of [ 1, 'options', { startTime: -1 }, { startTime: '5' } ]) {
    assert.throws(() => performance.mark('bad', options), TypeError, 'options are checked');
}

let error;

try {
    performance.mark('bad', { detail() {} });
} catch (e) {
    error = e;
}

assert.eq(error?.name, 'DataCloneError', 'detail has to be cloneable');
assert.eq(performance.getEntriesByName('bad').length, 0, 'a mark that throws is not recorded');
assert.throws(() => performance.measure('m', 'bad'), SyntaxError, 'a mark that throws cannot start a measure');
