import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// A preload can handle that the module of a worker can't be loaded. There is nothing to go on with
// then, so the worker ends instead of keeping the program running.
const dir = await neko.makeTempDir('test-worker-load-error-XXXXXX');

try {
    const preload = path.join(dir, 'preload.js');

    await neko.writeFile(preload, `
        addEventListener('error', event => {
            event.preventDefault();
            console.log('handled');
        });
    `);

    const { status, stdout, stderr } = await runProgram([ neko.exePath, '--preload', preload, 'eval', `
        new Worker('./does-not-exist.js').onerror = () => console.log('error event');
    ` ]);

    assert.eq(stderr, '');
    assert.eq(stdout, 'handled');
    assert.eq(status.exit_status, 0);
} finally {
    await neko.remove(dir);
}
