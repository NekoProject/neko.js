// terminate() interrupts a WASI call that waits in the system.
import assert from 'neko:assert';
import path from 'neko:path';

const helper = path.join(import.meta.dirname, 'helpers', 'wasi-worker-terminate.js');
const isWindows = navigator.userAgentData.platform === 'Windows';
const dir = await neko.makeTempDir('test-wasi-worker-terminate-XXXXXX');

async function run(call) {
    const proc = neko.spawn([ neko.exePath, 'run', helper, call, dir ], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
    // Without the interrupt, some of the calls never return.
    const timer = setTimeout(() => proc.kill('SIGKILL'), 15000);
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    clearTimeout(timer);
    assert.eq(status.term_signal, null, `${call}: did not stop`);
    assert.eq(status.exit_status, 0, `${call}: ${stderr}`);
}

try {
    await neko.writeFile(path.join(dir, 'file'), '');

    // WAMR has no poll_oneoff on Windows, there are no FIFOs, and stdout is not a socket.
    const calls = [ 'read', 'write', 'late', 'close', 'js' ];

    if (!isWindows) {
        const mkfifo = neko.spawn([ 'mkfifo', path.join(dir, 'fifo') ]);

        assert.eq((await mkfifo.wait()).exit_status, 0, 'mkfifo');
        calls.push('sleep', 'until', 'poll', 'send', 'open');
    }

    // All of them, because each can fail by itself on one system.
    const results = await Promise.allSettled(calls.map(run));
    const errors = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message);

    assert.eq(errors.length, 0, `${errors.length} of ${calls.length} failed\n${errors.join('\n')}`);
} finally {
    await neko.remove(dir);
}
