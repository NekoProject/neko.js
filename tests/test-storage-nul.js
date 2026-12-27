// localStorage keys and values that contain NUL survive a restart.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-nul-XXXXXX'));

try {
    const env = { NEKO_HOME: tmpDir };
    const write = 'localStorage.setItem("a", "v\\0x"); localStorage.setItem("b\\0c", "y");';
    const read = 'console.log(JSON.stringify([ "a", "b\\0c", "b" ].map(key => localStorage.getItem(key))));';
    const first = await runProgram([ neko.exePath, 'eval', write + read ], { env });
    const second = await runProgram([ neko.exePath, 'eval', read ], { env });

    assert.deepEqual(JSON.parse(first.stdout), [ 'v\0x', 'y', null ], first.stderr);
    assert.deepEqual(JSON.parse(second.stdout), [ 'v\0x', 'y', null ], second.stderr);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
