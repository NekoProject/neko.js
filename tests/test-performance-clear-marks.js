import assert from 'neko:assert';

performance.mark('start');
performance.mark('end');
performance.measure('kept', 'start', 'end');

performance.clearMarks();
assert.eq(performance.getEntriesByType('mark').length, 0, 'all marks are cleared');
assert.eq(performance.getEntriesByType('measure').length, 1, 'clearing marks keeps the measures');
assert.throws(() => performance.measure('m', 'start'), SyntaxError, 'a cleared mark cannot start a measure');
assert.throws(() => performance.measure('m', undefined, 'end'), SyntaxError, 'a cleared mark cannot end a measure');
assert.eq(performance.getEntriesByName('m').length, 0, 'a measure that throws is not recorded');

const again = performance.mark('start');

performance.measure('m', 'start');
assert.eq(performance.getEntriesByName('m')[0].startTime, again.startTime, 'a new mark of the same name is used');
