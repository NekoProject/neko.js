import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const map = {
    version: 3,
    sources: [ '原始-😀.ts' ],
    names: [ 'größe' ],
    mappings: 'AAAAA',
};
const base64 = new TextEncoder().encode(JSON.stringify(map)).toBase64();

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-sourcemap-XXXXXX'));

try {
    const program = path.join(dir, 'main.js');

    await neko.writeFile(program,
        `console.log(new Error().stack);\n//# sourceMappingURL=data:application/json;base64,${base64}\n`);

    const { stdout, stderr } = await runProgram([ neko.exePath, 'run', program ]);

    assert.eq(stdout.split('\n')[0].trim(), 'at größe (原始-😀.ts:1:1)', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
