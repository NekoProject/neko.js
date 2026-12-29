// remove() goes back to the threadpool until everything is gone. When a worker is terminated, it
// has to stop, and to free what it had open.

import assert from 'neko:assert';
import path from 'neko:path';

import { runTeardownThreadpoolChild } from './helpers/teardown-threadpool-run.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-terminate-remove-XXXXXX'));

try {
    const { status, stdout, stderr } = await runTeardownThreadpoolChild('worker-terminate-threadpool.js', 'remove', dir);

    assert.eq(status.exit_status, 0, `child exited cleanly:\n${stderr}`);
    assert.ok(stdout.includes('remove: ok'), `the child terminated all its workers:\n${stdout}`);
} finally {
    await neko.remove(dir);
}
