import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// localStorage keeps its values in memory when its file is not a database, and
// leaves the file alone.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-invalid-XXXXXX'));

try {
    const dbPath = path.join(tmpDir, 'localStorage.db');
    const contents = 'not a database '.repeat(100);

    await neko.writeFile(dbPath, contents);

    const { status, stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'local-storage-write.js') ],
        { env: { NEKO_HOME: tmpDir } }
    );

    assert.eq(status.exit_status, 0, `localStorage works: ${stderr}`);
    assert.eq(stdout, '1 null 0', 'the values are kept in memory');
    assert.eq(new TextDecoder().decode(await neko.readFile(dbPath)), contents, 'the file is unchanged');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
