import assert from 'neko:assert';
import { inspect } from 'neko:utils';

import { checkResult, runTest } from './helpers.js';

// Together too long for one line.
const a = 'a'.repeat(40);
const b = 'b'.repeat(40);

const object = `{
  first: '${a}',
  second: '${b}'
}`;

assert.eq(inspect({ first: a, second: b }), object);
assert.eq(inspect({ first: a + b }), `{
  first: '${a}${b}'
}`);
assert.eq(inspect([ a, b ]), `[
  '${a}',
  '${b}'
]`);
assert.eq(inspect(Object.assign(Promise.resolve(a), { b })), `Promise {
  '${a}',
  b: '${b}'
}`);

assert.eq(inspect([ { first: a, second: b }, 1 ]), `[
  {
    first: '${a}',
    second: '${b}'
  },
  1
]`);
assert.eq(inspect(Promise.resolve({ first: a, second: b })), `Promise {
  {
    first: '${a}',
    second: '${b}'
  }
}`);

// Here the value itself stands on the first line.
assert.eq(inspect(Object.assign(/x/, { a, b })), `{ /x/
  a: '${a}',
  b: '${b}'
}`);

const { code, stdout, stderr } = await runTest('console.log({ first: "a".repeat(40), second: "b".repeat(40) });');

checkResult(stderr, '', 'stderr');
checkResult(stdout, `${object}\n`, 'stdout');
assert.eq(code, 0);
