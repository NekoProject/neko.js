import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// A key that isn't a string finds the value stored with it, and with the string
// it converts to.
const helper = path.join(import.meta.dirname, 'helpers', 'storage-key-to-string.js');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-key-XXXXXX'));

try {
    for (const name of [ 'sessionStorage', 'localStorage' ]) {
        const { status, stderr } = await runProgram([ neko.exePath, 'run', helper, name ], { env: { NEKO_HOME: tmpDir } });

        assert.eq(status.exit_status, 0, `${name}: ${stderr}`);
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
