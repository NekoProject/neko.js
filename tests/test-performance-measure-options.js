import assert from 'neko:assert';

performance.mark('a', { startTime: 7 });
performance.mark('b', { startTime: 20 });

function check(options, startTime, duration) {
    const measure = performance.measure('m', options);
    const text = JSON.stringify(options);

    assert.eq(measure.startTime, startTime, `startTime for ${text}`);
    assert.eq(measure.duration, duration, `duration for ${text}`);
}

check({ start: 10, end: 25 }, 10, 15);
check({ start: 10, duration: 5 }, 10, 5);
check({ end: 25, duration: 5 }, 20, 5);
check({ end: 25 }, 0, 25);
check({ start: 0, end: 0 }, 0, 0);
check({ start: 'a', end: 'b' }, 7, 13);
check({ start: 'a', duration: 5 }, 7, 5);
check({ end: 'b', duration: 5 }, 15, 5);
check({ start: 'a', end: 25 }, 7, 18);

for (const [ options, startTime ] of [ [ { start: 'a' }, 7 ], [ { start: 0 }, 0 ], [ {}, 0 ], [ null, 0 ] ]) {
    const before = performance.now();
    const measure = performance.measure('now', options);
    const end = measure.startTime + measure.duration;

    assert.eq(measure.startTime, startTime, 'startTime without an end');
    // Adding up the two can round the result.
    assert.ok(end >= before - 0.001 && end <= performance.now() + 0.001, 'a measure ends now by default');
    assert.eq(measure.detail, null, 'detail is null by default');
}

assert.eq(performance.measure('m', {}, 'b').duration, 20, 'an end mark can follow empty options');

const detail = { x: 1 };
const measure = performance.measure('detail', { start: 1, end: 2, detail });

detail.x = 2;
assert.deepEqual(measure.detail, { x: 1 }, 'detail is a copy');
assert.deepEqual(performance.getEntriesByName('detail')[0].detail, { x: 1 }, 'detail is recorded');

performance.clearMeasures();

for (const options of [ { start: 1, end: 2, duration: 1 }, { start: -1 }, { end: -1 }, { start: 1, duration: -1 } ]) {
    assert.throws(() => performance.measure('bad', options), TypeError, `${JSON.stringify(options)} is refused`);
}

assert.throws(() => performance.measure('bad', { start: 1 }, 'b'), TypeError, 'an end mark cannot follow a start');
assert.throws(() => performance.measure('bad', { end: 1 }, 'b'), TypeError, 'an end mark cannot follow an end');
assert.throws(() => performance.measure('bad', { start: 'missing' }), SyntaxError, 'the start mark has to exist');
assert.throws(() => performance.measure('bad', { end: 'missing' }), SyntaxError, 'the end mark has to exist');
assert.eq(performance.getEntriesByType('measure').length, 0, 'a measure that throws is not recorded');
