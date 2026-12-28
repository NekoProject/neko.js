import assert from 'neko:assert';

function names(type) {
    return performance.getEntriesByType(type).map(entry => entry.name).join();
}

for (let i = 0; i < 2; i++) {
    performance.mark('a');
    performance.measure('a');
    performance.mark('b');
    performance.measure('b');
}

performance.clearMarks('missing');
performance.clearMeasures('missing');
assert.eq(names('mark'), 'a,b,a,b', 'clearing an unknown mark keeps the marks');
assert.eq(names('measure'), 'a,b,a,b', 'clearing an unknown measure keeps the measures');

performance.clearMarks('a');
assert.eq(names('mark'), 'b,b', 'all marks of that name are cleared');
assert.eq(names('measure'), 'a,b,a,b', 'clearing marks keeps measures of the same name');
assert.throws(() => performance.measure('m', 'a'), SyntaxError, 'a cleared mark cannot start a measure');

performance.mark('a');
performance.clearMeasures('a');
assert.eq(names('measure'), 'b,b', 'all measures of that name are cleared');
assert.eq(names('mark'), 'b,b,a', 'clearing measures keeps marks of the same name');

performance.clearMarks('a');
performance.clearMarks('a');
assert.eq(names('mark'), 'b,b', 'clearing the same name again changes nothing');
