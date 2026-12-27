// close() finalizes the statements of the database, so that nothing can be
// written through them and the file is closed.
import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-sqlite-close-XXXXXX'));

try {
    const file = path.join(tmpDir, 'test.db');
    const db = new Database(file);

    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE test (x)');

    const insert = db.prepare('INSERT INTO test VALUES (?)');
    const transaction = db.transaction(x => insert.run(x));

    insert.run(1);
    transaction(2);
    db.prepare('SELECT * FROM test').finalize();

    const names = async () => (await Array.fromAsync(await neko.readDir(tmpDir))).map(entry => entry.name);

    assert.ok((await names()).includes('test.db-wal'));

    db.exec('BEGIN');
    insert.run(3);
    db.close();

    // SQLite removes this file when the last connection is closed.
    assert.falsy((await names()).includes('test.db-wal'), 'the connection is closed');

    assert.throws(() => insert.run(4), Error);
    assert.throws(() => insert.all(4), Error);
    assert.throws(() => transaction(5), Error);
    assert.throws(() => transaction.immediate(5), Error);
    assert.throws(() => db.loadExtension('nope'), Error);
    insert.finalize();
    db.close();

    using other = new Database(file);

    assert.deepEqual(other.prepare('SELECT x FROM test ORDER BY x').all().map(row => row.x), [ 1, 2 ]);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
