import assert from 'neko:assert';

const one = { toString: () => '1' };

assert.eq(performance.mark(1).name, '1', 'the name of a mark is a string');
assert.eq(performance.measure(1).name, '1', 'the name of a measure is a string');
assert.eq(performance.mark(undefined).name, 'undefined', 'undefined is converted, too');

for (const name of [ 1, '1', one ]) {
    assert.eq(performance.getEntriesByName(name).length, 2, 'entries are found by the converted name');
}

performance.mark('1', { startTime: 5 });
assert.eq(performance.measure('m', 1).startTime, 5, 'a number as the start is the name of a mark');
assert.eq(performance.measure('m', undefined, one).duration, 5, 'the name of the end mark is converted');

performance.clearMarks('1');
assert.eq(performance.getEntriesByType('mark').length, 1, 'clearMarks() clears the mark of a number');
performance.mark('1');
performance.clearMarks(1);
assert.eq(performance.getEntriesByType('mark').length, 1, 'clearMarks() converts the name');
assert.throws(() => performance.measure('m', '1'), SyntaxError, 'a cleared mark cannot start a measure');

performance.clearMeasures(1);
assert.eq(performance.getEntriesByName('1').length, 0, 'clearMeasures() converts the name');

assert.throws(() => performance.mark(Symbol('s')), TypeError, 'a symbol cannot be a name');
