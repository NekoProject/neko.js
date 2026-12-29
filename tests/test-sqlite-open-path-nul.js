import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-sqlite-path-nul-XXXXXX'));
const file = path.join(dir, 'data.db');

try {
    assert.throws(() => new Database(`${file}\0.png`), TypeError);

    const error = await neko.stat(file).catch(e => e);

    assert.eq(error.code, 'ENOENT', 'no database was created');
} finally {
    await neko.remove(dir, { recursive: true });
}
