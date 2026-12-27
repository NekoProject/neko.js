// An integer that a number can't hold is an error, and can be read as a BigInt.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();
const max = BigInt(Number.MAX_SAFE_INTEGER);
const unsafe = [ max + 1n, max + 2n, -max - 1n, 2n ** 63n - 1n, -(2n ** 63n) ];
const stmt = db.prepare('SELECT ?1 x');
const read = value => stmt.all(value)[0].x;

for (const value of [ 0n, 1n, max, -max ]) {
    assert.eq(read(value), Number(value));
}

for (const value of unsafe) {
    assert.throws(() => read(value), RangeError, `${value}`);
}

assert.eq(read(1n), 1, 'the statement still works after the error');

stmt.setReadBigInts(true);

for (const value of [ 0n, 1n, ...unsafe ]) {
    assert.eq(read(value), value);
}

assert.eq(read(1.5), 1.5, 'only integers are read as BigInt');

stmt.setReadBigInts(false);
assert.eq(read(1n), 1);

// Options
const sql = 'SELECT 1 x';
const bigDb = new Database(':memory:', { readBigInts: true });

assert.eq(db.prepare(sql, { readBigInts: true }).all()[0].x, 1n);
assert.eq(bigDb.prepare(sql).all()[0].x, 1n);
assert.eq(bigDb.prepare(sql, { readBigInts: false }).all()[0].x, 1);

for (const value of [ null, 0, 1, 'true' ]) {
    assert.throws(() => new Database(':memory:', { readBigInts: value }), TypeError);
    assert.throws(() => db.prepare(sql, { readBigInts: value }), TypeError);
    assert.throws(() => stmt.setReadBigInts(value), TypeError);
}

stmt.finalize();
assert.throws(() => stmt.setReadBigInts(true), Error, 'the statement is finalized');

// The rows are thrown away, so there is nothing to convert.
db.prepare('SELECT 9007199254740993').run();

// The error does not leave a write unfinished.
db.exec('CREATE TABLE test (x)');
assert.throws(() => db.prepare('INSERT INTO test VALUES (9007199254740993) RETURNING x').all(), RangeError);
assert.falsy(db.inTransaction);
assert.eq(db.prepare('SELECT CAST(x AS TEXT) x FROM test').all()[0].x, '9007199254740993');

db.close();
bigDb.close();
