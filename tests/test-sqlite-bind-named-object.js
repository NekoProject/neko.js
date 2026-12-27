// Any object on its own holds named parameters, unless it is an array or a
// buffer. The results are those of node:sqlite.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


class User {
    $a = 1;
}

class Admin extends User {
    $b = 2;
}

class Accessor {
    get $a() {
        return 1;
    }
}

const db = new Database();
const stmt = db.prepare('SELECT $a a, $b b');
const read = params => ({ ...stmt.all(params)[0] });

for (const params of [
    { $a: 1 },
    new User(),
    Object.assign(Object.create(null), { $a: 1 }),
    Object.assign(new Date(), { $a: 1 }),
    Object.assign(() => {}, { $a: 1 }),
    new Proxy({ $a: 1 }, {}),
]) {
    assert.deepEqual(read(params), { a: 1, b: null });
}

assert.deepEqual(read(new Admin()), { a: 1, b: 2 });
assert.deepEqual(read({ $a: Uint16Array.of(0), $b: null }), { a: new Uint8Array(2), b: null });

// Only own enumerable properties count, and these objects have none.
for (const params of [
    {},
    new Accessor(),
    Object.create({ $a: 1 }),
    new Date(),
    new Map([ [ '$a', 1 ] ]),
    new Set([ 1 ]),
    /x/,
    () => {},
]) {
    assert.deepEqual(read(params), { a: null, b: null });
}

assert.throws(() => read({ $c: 1 }), ReferenceError);

// As one of several values, or in an array, an object is an error.
const positional = db.prepare('SELECT ?, ?');

for (const value of [ {}, new User(), new Date(), new Map(), () => {} ]) {
    assert.throws(() => positional.all(1, value), TypeError);
    assert.throws(() => positional.all([ value ]), TypeError);
}

db.exec('CREATE TABLE users (a, b)');
db.prepare('INSERT INTO users VALUES ($a, $b)').run(new Admin());
assert.deepEqual({ ...db.prepare('SELECT * FROM users').all()[0] }, { a: 1, b: 2 });

db.close();
