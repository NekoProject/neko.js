// A single parameter is bound the same way on its own and in an array.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();
const stmt = db.prepare('SELECT typeof(?1) type, hex(?1) hex');
const bytes = Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7);
const values = [
    [ null, 'null', '' ],
    [ 'A', 'text', '41' ],
    [ '', 'text', '' ],
    [ true, 'integer', '31' ],
    [ new Uint8Array(), 'blob', '' ],
    [ Uint8Array.of(65), 'blob', '41' ],
    [ bytes.subarray(1, 3), 'blob', '0102' ],
    [ new Uint8ClampedArray(bytes.buffer, 1, 2), 'blob', '0102' ],
    [ new Uint16Array(bytes.buffer, 2, 2), 'blob', '02030405' ],
    [ new BigInt64Array(1), 'blob', '0000000000000000' ],
    [ new DataView(bytes.buffer, 3, 2), 'blob', '0304' ],
    [ new DataView(new ArrayBuffer(0)), 'blob', '' ],
    [ bytes.buffer, 'blob', '0001020304050607' ],
    [ new ArrayBuffer(0), 'blob', '' ],
    [ new SharedArrayBuffer(2), 'blob', '0000' ],
];

db.exec('CREATE TABLE test (x)');

const insert = db.prepare('INSERT INTO test VALUES (?)');

for (const [ value, type, hex ] of values) {
    const name = Object.prototype.toString.call(value);

    assert.deepEqual({ ...stmt.all(value)[0] }, { type, hex }, name);
    assert.deepEqual({ ...stmt.all([ value ])[0] }, { type, hex }, `${name} in an array`);
    insert.run(value);
}

assert.deepEqual(
    db.prepare('SELECT typeof(x) type FROM test ORDER BY rowid').all().map(row => row.type),
    values.map(([ , type ]) => type)
);

const detached = new ArrayBuffer(1);

detached.transfer();

for (const value of [ Symbol(), undefined, detached ]) {
    assert.throws(() => stmt.all(value), TypeError);
    assert.throws(() => stmt.all([ value ]), TypeError);
    assert.throws(() => insert.run(value), TypeError);
}

db.close();
