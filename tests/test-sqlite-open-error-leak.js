// A database that can't be opened leaves nothing behind: SQLite hands out a
// handle even then.
import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform !== 'Linux' || neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'sqlite-open-error.js') ], {
    env: {
        ...neko.env,
        // By default ASan keeps 256 MB of freed memory around, which would look like a leak.
        ASAN_OPTIONS: `${neko.env.ASAN_OPTIONS ?? ''}:quarantine_size_mb=0:thread_local_quarantine_size_kb=0`,
    },
    stdout: 'pipe',
    stderr: 'pipe',
});
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 0, `child exited cleanly:\n${stderr}`);

const growthMiB = parseFloat(stdout);

assert.ok(growthMiB < 8, `RSS grew ${growthMiB.toFixed(1)} MiB over 20000 failures`);
