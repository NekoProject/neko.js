// A transaction that fails to commit does not affect the next one.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();

db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE parent (id INTEGER PRIMARY KEY);
    CREATE TABLE child (parent REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED);
`);

const exec = db.transaction(sql => db.exec(sql));

// Deferred constraints are checked by COMMIT.
assert.throws(() => exec('INSERT INTO child VALUES (9)'), Error);
assert.falsy(db.inTransaction, 'the failed transaction is rolled back');

exec('INSERT INTO parent VALUES (1)');

assert.eq(db.prepare('SELECT * FROM parent').all().length, 1, 'the next one is committed');
assert.eq(db.prepare('SELECT * FROM child').all().length, 0);

db.close();
