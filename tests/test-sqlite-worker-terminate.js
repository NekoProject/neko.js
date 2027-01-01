// terminate() stops a Worker that is in a SQLite query, and no JS of the Worker runs afterwards.
// SQLite can't be stopped while it waits for a lock, so terminate() doesn't wait for that, and nothing is
// written once it has the lock.
import assert from 'neko:assert';
import path from 'neko:path';

const helper = path.join(import.meta.dirname, 'helpers', 'sqlite-worker-terminate.js');
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'sqlite-worker-terminate-XXXXXX'));

async function ends(call) {
    const args = [ neko.exePath, 'run', helper, call, path.join(dir, `${call}.db`) ];
    const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
    // No call ends by itself before this.
    const timer = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 100000 : 15000);
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    clearTimeout(timer);
    assert.eq(status.term_signal, null, `${call}: did not stop\n${stdout}${stderr}`);
    assert.eq(status.exit_status, 0, `${call}: ${stderr}`);
    assert.eq(stdout.trim(), 'terminated', `${call}: no JS runs after the call`);
    assert.eq(stderr, '', call);
}

const calls = [
    'exec', 'run', 'all', 'repeated', 'insert', 'wal', 'transaction', 'callback',
    'locked-exec', 'locked-statements', 'locked-insert', 'locked-endless', 'locked-prepare', 'locked-check',
    'locked-pragma', 'locked-schema', 'locked-run', 'locked-all', 'read-insert', 'read-returning',
    'read-callback',
];
const results = await Promise.allSettled(calls.map(ends));
const errors = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message);

await neko.remove(dir, { recursive: true });
assert.eq(errors.length, 0, `${errors.length} of ${calls.length} failed\n${errors.join('\n')}`);
