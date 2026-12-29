// File names are bytes on Linux. remove() read them as strings, and could not delete a file whose
// name is not valid UTF-8.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

if (navigator.userAgentData.platform === 'Linux') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));
    const { status, stderr } = await runProgram([ 'sh', '-c', 'mkdir "$(printf "\\377")" && touch "$(printf "\\377/\\376")"' ], { cwd: dir });

    assert.eq(status.exit_status, 0, stderr);
    await neko.remove(dir);
    assert.eq(await neko.stat(dir).catch(e => e.code), 'ENOENT', 'nothing is left');
}
