import assert from 'neko:assert';

function names(entries) {
    return entries.map(entry => entry.name).join();
}

assert.eq(performance.getEntries().length, 0, 'there are no entries at first');

performance.mark('late', { startTime: 30 });
performance.measure('x', { start: 20, end: 25 });
performance.mark('x', { startTime: 10 });
performance.measure('early', { start: 5, end: 40 });
performance.mark('x', { startTime: 40 });
performance.measure('x', { start: 10, end: 50 });

assert.eq(names(performance.getEntriesByType('mark')), 'x,late,x', 'marks are sorted by startTime');
assert.eq(names(performance.getEntriesByType('measure')), 'early,x,x', 'measures are sorted by startTime');
assert.eq(names(performance.getEntries()), 'early,x,x,x,late,x', 'all entries are sorted by startTime');

function found(...args) {
    return performance.getEntriesByName(...args).map(entry => `${entry.entryType} ${entry.startTime}`).join();
}

assert.eq(found('x'), 'mark 10,measure 10,measure 20,mark 40', 'marks and measures are found without a type');
assert.eq(found('x', undefined), found('x'), 'undefined stands for no type');
assert.eq(found('x', 'mark'), 'mark 10,mark 40', 'only marks are found');
assert.eq(found('x', 'measure'), 'measure 10,measure 20', 'only measures are found');
assert.eq(found('x', { toString: () => 'mark' }), found('x', 'mark'), 'the type is converted to a string');

for (const type of [ 'resource', '', null ]) {
    assert.eq(found('x', type), '', `there are no entries of the type ${JSON.stringify(type)}`);
}

performance.getEntries().length = 0;
performance.getEntriesByType('mark').length = 0;
assert.eq(performance.getEntries().length, 6, 'changing a result keeps the entries');

performance.clearMarks();
performance.clearMeasures();

performance.measure('measure 1', { start: 1, end: 2 });
performance.mark('mark 1', { startTime: 1 });
performance.measure('measure 2', { start: 1, end: 3 });
performance.mark('mark 2', { startTime: 1 });
assert.eq(names(performance.getEntries()), 'mark 1,mark 2,measure 1,measure 2', 'marks come first at the same startTime');
