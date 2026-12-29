// The library or function before the null byte is another one than the program asked for.
import assert from 'neko:assert';
import { Database } from 'neko:sqlite';

const suffix = { Linux: 'so', macOS: 'dylib', Windows: 'dll' }[navigator.userAgentData.platform];
const file = `./build/libsqlite-test.${suffix}`;
const nulError = /^TypeError: .* must be a string without null bytes$/;
const db = new Database();

assert.throws(() => db.loadExtension(`${file}\0.png`, 'sqlite_test_ext_init'), nulError, 'path');
assert.throws(() => db.loadExtension(file, 'sqlite_test_ext_init\0x'), nulError, 'entrypoint');
assert.throws(() => db.prepare('SELECT testfn();').all(), Error, 'the extension was not loaded');
db.close();
