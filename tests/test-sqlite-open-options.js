// Options that are left out have their defaults: create is true, readOnly false.
import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-sqlite-options-XXXXXX'));

try {
    const creating = [ undefined, {}, { readOnly: false }, { create: true }, { create: undefined }, { readBigInts: true } ];
    const failing = [ { create: false }, { create: false, readOnly: false }, { readOnly: true }, { readOnly: true, create: true } ];

    for (const [ i, options ] of creating.entries()) {
        using db = new Database(path.join(tmpDir, `new-${i}.db`), options);

        db.exec('CREATE TABLE test (x)');
    }

    for (const options of failing) {
        const file = path.join(tmpDir, 'missing.db');

        assert.throws(() => new Database(file, options), Error, JSON.stringify(options));
        await assertMissing(file);
    }

    const existing = path.join(tmpDir, 'new-0.db');

    for (const options of [ { readOnly: true }, { readOnly: true, create: true }, { readOnly: true, create: false } ]) {
        using db = new Database(existing, options);

        assert.eq(db.prepare('SELECT * FROM test').all().length, 0);
        assert.throws(() => db.exec('INSERT INTO test VALUES (1)'), Error, 'read-only');
    }

    using db = new Database(existing, { create: false });

    db.exec('INSERT INTO test VALUES (1)');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}

async function assertMissing(file) {
    try {
        await neko.stat(file);
    } catch (e) {
        assert.eq(e.code, 'ENOENT');

        return;
    }

    assert.fail(`${file} exists`);
}
