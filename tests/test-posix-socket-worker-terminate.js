// terminate() interrupts a call of neko:posix-socket that waits in the system.
import assert from 'neko:assert';
import path from 'neko:path';

const helper = path.join(import.meta.dirname, 'helpers', 'posix-socket-worker-terminate.js');

async function run(call) {
    const proc = neko.spawn([ neko.exePath, 'run', helper, call ], { stdout: 'ignore', stderr: 'pipe' });
    // Without the interrupt, most of the calls never return.
    const timer = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 100000 : 15000);
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    clearTimeout(timer);
    assert.eq(status.term_signal, null, `${call}: did not stop`);
    assert.eq(status.exit_status, 0, `${call}: ${stderr}`);
}

// neko:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const calls = [
        'accept', 'accepted', 'connect', 'recv', 'recvmsg', 'read', 'late', 'write', 'sendmsg', 'close', 'idle',
    ];

    // All of them, because each can fail by itself on one system.
    const results = await Promise.allSettled(calls.map(run));
    const errors = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message);

    assert.eq(errors.length, 0, `${errors.length} of ${calls.length} failed\n${errors.join('\n')}`);
}
