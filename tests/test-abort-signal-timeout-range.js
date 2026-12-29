// AbortSignal.timeout() takes integers from 0 to 4294967295 and nothing else, as in Node.
import assert from 'neko:assert';

const notInRange = [ -1, -0.5, 0.5, 2 ** 32, 2 ** 53, -(2 ** 40), NaN, Infinity, -Infinity ];

for (const delay of notInRange) {
    assert.throws(() => AbortSignal.timeout(delay), RangeError, `${delay}`);
}

const notNumbers = {
    'undefined': undefined,
    'null': null,
    'a string': '5',
    'a boolean': true,
    'a BigInt': 5n,
    'a symbol': Symbol('5'),
    'an array': [ 5 ],
    'an object with valueOf()': { valueOf: () => 5 },
};

for (const [ name, delay ] of Object.entries(notNumbers)) {
    assert.throws(() => AbortSignal.timeout(delay), TypeError, name);
}

assert.throws(() => AbortSignal.timeout(), TypeError, 'no argument');

const longest = AbortSignal.timeout(2 ** 32 - 1);
const shortest = [ 0, -0 ].map(delay => AbortSignal.timeout(delay));

assert.ok(shortest.every(signal => !signal.aborted), 'a delay of 0 does not abort at once');

await new Promise(resolve => {
    setTimeout(resolve, 50);
});
assert.ok(shortest.every(signal => signal.aborted), 'a delay of 0 aborts');
assert.ok(!longest.aborted, 'the maximum is not shortened');
