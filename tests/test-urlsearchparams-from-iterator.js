import assert from 'neko:assert';

const params = new URLSearchParams('a=1&b=2&utm=x');

assert.eq(String(new URLSearchParams(params.entries())), 'a=1&b=2&utm=x');
assert.eq(String(new URLSearchParams(params[Symbol.iterator]())), 'a=1&b=2&utm=x');
assert.eq(String(new URLSearchParams(params.entries().filter(([ key ]) => key !== 'utm'))), 'a=1&b=2');

const iterator = params.entries();

iterator.next();
assert.eq(String(new URLSearchParams(iterator)), 'b=2&utm=x', 'what is left of it');
assert.throws(() => new URLSearchParams(params.keys()), TypeError);
