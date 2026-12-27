// run() reports an error that only happens after the first row.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';


const db = new Database();
const stmt = db.prepare("SELECT json(column1) FROM (VALUES ('1'), (?))");

stmt.run('2');
assert.throws(() => stmt.run('{'), Error, 'malformed JSON in the second row');
stmt.run('2');
db.close();
