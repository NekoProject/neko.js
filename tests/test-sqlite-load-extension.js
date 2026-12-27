import assert from 'tjs:assert';
import { Database } from 'tjs:sqlite';

const suffix = { Linux: 'so', macOS: 'dylib', Windows: 'dll' }[navigator.userAgentData.platform];

const db = new Database();

db.loadExtension(`./build/libsqlite-test.${suffix}`, 'sqlite_test_ext_init');
assert.eq(db.prepare('SELECT testfn();').all()[0]['testfn()'], 43);
db.close();
