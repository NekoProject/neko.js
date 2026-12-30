import assert from 'neko:assert';
import { inspect } from 'neko:utils';

import { checkResult, runTest } from './helpers.js';

function rejected(reason) {
    const promise = Promise.reject(reason);

    promise.catch(() => {});

    return promise;
}

const pending = new Promise(() => {});

assert.eq(inspect(Promise.resolve(1)), 'Promise { 1 }');
assert.eq(inspect(Promise.resolve()), 'Promise { undefined }');
assert.eq(inspect(Promise.resolve('a')), 'Promise { \'a\' }');
assert.eq(inspect(rejected(2)), 'Promise { <rejected> 2 }');
assert.eq(inspect(pending), 'Promise { <pending> }');
assert.eq(inspect((async () => ({ a: 1 }))()), 'Promise { { a: 1 } }');
assert.eq(inspect(rejected(rejected(3))), 'Promise { <rejected> Promise { <rejected> 3 } }');
assert.eq(inspect(Object.assign(Promise.resolve(1), { a: 2 })), 'Promise { 1, a: 2 }');
assert.eq(inspect([ pending, { a: Promise.resolve(1) } ]), '[ Promise { <pending> }, { a: Promise { 1 } } ]');

// The class decides, not the prototype.
assert.eq(inspect(Object.create(Promise.prototype)), '{}');
assert.eq(inspect(Object.setPrototypeOf(Promise.resolve(1), null)), 'Promise { 1 }');

// The result is one level deeper than its promise.
assert.eq(inspect(Promise.resolve({ a: { b: { c: 1 } } })), 'Promise { { a: { b: [Object] } } }');
assert.eq(inspect({ a: { b: { c: pending } } }), '{ a: { b: { c: [Promise] } } }');
assert.eq(inspect(Promise.resolve({ a: 1 }), { depth: 0 }), 'Promise { [Object] }');
assert.eq(inspect(Promise.resolve({ a: { b: { c: 1 } } }), { depth: null }), 'Promise { { a: { b: { c: 1 } } } }');

const { promise: rejectedWithItself, reject } = Promise.withResolvers();

reject(rejectedWithItself);
rejectedWithItself.catch(() => {});
assert.eq(inspect(rejectedWithItself), 'Promise { <rejected> [Circular] }');

const holder = {};

holder.promise = Promise.resolve(holder);
assert.eq(inspect(holder), '{ promise: Promise { [Circular] } }');

assert.eq(inspect(pending, { colors: true }), 'Promise { \x1b[36m<pending>\x1b[39m }');
assert.eq(inspect(rejected(1), { colors: true }), 'Promise { \x1b[36m<rejected>\x1b[39m \x1b[33m1\x1b[39m }');

assert.ok(inspect(rejected(new TypeError('no'))).includes('<rejected> TypeError: no\n'));

const { code, stdout, stderr } = await runTest('console.log(Promise.resolve(1)); console.log(Promise.resolve(1), new Promise(() => {}));');

checkResult(stderr, '', 'stderr');
checkResult(stdout, 'Promise { 1 }\nPromise { 1 } Promise { <pending> }\n', 'stdout');
assert.eq(code, 0);

// Printing a rejected promise does not handle the rejection.
const unhandled = await runTest('console.log(Promise.reject(new Error("no")));');

assert.ok(unhandled.stdout.startsWith('Promise {'));
assert.ok(unhandled.stderr.includes('Error: no'));
assert.eq(unhandled.code, 1);
