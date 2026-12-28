import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// The items of a Storage are its properties: they can be found, listed and deleted as such.
const helper = path.join(import.meta.dirname, 'helpers', 'storage-properties.js');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-properties-XXXXXX'));

try {
    const env = { NEKO_HOME: tmpDir };

    for (const name of [ 'sessionStorage', 'localStorage' ]) {
        const { status, stderr } = await runProgram([ neko.exePath, 'run', helper, name ], { env });

        assert.eq(status.exit_status, 0, `${name}: ${stderr}`);
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
