import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// With a read-only database, localStorage has the stored values and keeps
// changes in memory. Root can write the file anyway, so this only finds
// failures when it runs as another user.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-readonly-XXXXXX'));

try {
    const env = { NEKO_HOME: tmpDir };
    const setup = await runProgram([ neko.exePath, 'eval', 'localStorage.setItem("old", "stored")' ], { env });

    assert.eq(setup.status.exit_status, 0, `the database is created: ${setup.stderr}`);
    await neko.chmod(path.join(tmpDir, 'localStorage.db'), 0o444);

    const read = await runProgram([ neko.exePath, 'eval', 'console.log(localStorage.getItem("old"))' ], { env });

    assert.eq(read.stdout, 'stored', `the stored value is read: ${read.stderr}`);

    const { status, stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'local-storage-write.js') ],
        { env }
    );

    assert.eq(status.exit_status, 0, `writing does not throw: ${stderr}`);
    assert.eq(stdout, '1 null 0', 'the changes are kept in memory');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
