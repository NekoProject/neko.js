// Every BigInt that fits in 64 bits can be bound; others are refused.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();
const positional = db.prepare('SELECT typeof(?1) type, CAST(?1 AS TEXT) text');
const named = db.prepare('SELECT CAST($x AS TEXT) text');
const max = 2n ** 63n - 1n;
const min = -(2n ** 63n);

for (const value of [ 0n, 1n, -1n, 2n ** 31n - 1n, 2n ** 31n, -(2n ** 31n), -(2n ** 31n) - 1n, 2n ** 53n + 1n, max, min ]) {
    assert.deepEqual({ ...positional.all(value)[0] }, { type: 'integer', text: String(value) });
    assert.eq(named.all({ $x: value })[0].text, String(value));
}

for (const value of [ max + 1n, min - 1n, 2n ** 64n, 2n ** 64n + 5n, -(2n ** 200n) ]) {
    assert.throws(() => positional.all(value), TypeError, `${value} does not fit`);
    assert.throws(() => named.all({ $x: value }), TypeError, `${value} does not fit`);
}

db.close();
