// run() completes a statement that returns rows: its changes are committed and
// it holds no locks.
import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-sqlite-returning-XXXXXX'));

try {
    using db = new Database(path.join(tmpDir, 'test.db'));
    using other = new Database(path.join(tmpDir, 'test.db'));
    const values = database => database.prepare('SELECT x FROM test ORDER BY x').all().map(row => row.x);

    db.exec('CREATE TABLE test (x)');

    const insert = db.prepare('INSERT INTO test VALUES (?1), (?1 + 1) RETURNING x');

    insert.run(1);
    assert.deepEqual(values(other), [ 1, 2 ], 'another connection sees the rows');
    other.exec('INSERT INTO test VALUES (3)');

    db.transaction(() => insert.run(4))();
    assert.falsy(db.inTransaction);
    assert.deepEqual(values(other), [ 1, 2, 3, 4, 5 ], 'the transaction is committed');

    db.prepare('SELECT * FROM test').run();
    other.exec('INSERT INTO test VALUES (6)');
    assert.deepEqual(values(db), [ 1, 2, 3, 4, 5, 6 ], 'another connection can write after a SELECT');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
