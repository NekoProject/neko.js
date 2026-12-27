// Text that contains NUL is read back whole.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();
const names = [ '', '\0', 'admin', 'admin\0', 'admin\0x', 'é\0中😀' ];

db.exec('CREATE TABLE users (name TEXT UNIQUE)');

const ins = db.prepare('INSERT INTO users VALUES (?)');

for (const name of names) {
    ins.run(name);
}

assert.deepEqual(db.prepare('SELECT name FROM users ORDER BY rowid').all().map(row => row.name), names);

for (const name of names) {
    assert.deepEqual(db.prepare('SELECT name FROM users WHERE name = ?').all(name).map(row => row.name), [ name ]);
}

db.close();
