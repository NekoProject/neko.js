// A program that is given as a file: URL with x/../ in it is the same module as
// the one that its imports load again.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-run-url-XXXXXX'));

try {
    await neko.writeFile(path.join(dir, 'main.js'), 'import \'./dep.js\'; console.log(\'main\');');
    await neko.writeFile(path.join(dir, 'dep.js'), 'import \'./main.js\'; console.log(\'dep\');');

    const url = `file:///${dir.replaceAll('\\', '/').replace(/^\//, '')}/x/../main.js`;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'run', url ]);

    assert.eq(stdout.replaceAll('\r', ''), 'dep\nmain', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
