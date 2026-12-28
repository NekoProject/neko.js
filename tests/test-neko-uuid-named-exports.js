import assert from 'neko:assert';
import uuid, { v7, validate } from 'neko:uuid';
import * as ns from 'neko:uuid';

assert.ok(validate(v7()), 'named exports can be imported');

const named = Object.keys(ns).filter(name => name !== 'default').sort();

assert.deepEqual(named, [
    'MAX', 'NIL', 'parse', 'stringify', 'v1', 'v1ToV6', 'v3', 'v4', 'v5', 'v6', 'v6ToV1', 'v7', 'validate', 'version',
]);
assert.deepEqual(Object.keys(uuid).sort(), named, 'the default export has the same names');

for (const name of named) {
    assert.ok(uuid[name] === ns[name], `${name} is the same in both`);
}
