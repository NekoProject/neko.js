// A Worker can't be stopped while it is in a C function, but terminate() doesn't wait for one that
// takes long, and no JS of the Worker runs afterwards. As in Node.js, the program ends once the C
// function has returned, unless it calls neko.exit().
import assert from 'neko:assert';
import path from 'neko:path';

const helper = path.join(import.meta.dirname, 'helpers', 'ffi-worker-terminate.js');

async function run(call) {
    const begin = performance.now();
    const proc = neko.spawn([ neko.exePath, 'run', helper, call ], { stdout: 'pipe', stderr: 'pipe' });
    // C never returns before terminate() does.
    const timer = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 100000 : 15000);
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    clearTimeout(timer);
    assert.eq(status.term_signal, null, `${call}: did not stop\n${stdout}${stderr}`);

    return { code: status.exit_status, stdout: stdout.trim(), stderr, time: performance.now() - begin };
}

async function ends(call) {
    const { code, stdout, stderr } = await run(call);

    assert.eq(code, 0, `${call}: ${stderr}`);
    assert.eq(stdout, 'terminated', `${call}: no JS runs after C has returned`);
    assert.eq(stderr, '', call);
}

const checks = [
    ends('wait'),
    ends('callback'),
    ends('busy'),
    ends('builtin'),
    ends('nested'),
    ends('outer'),
    ends('short'),
    run('exit').then(({ code, stdout }) => {
        assert.eq(code, 7, 'neko.exit() does not wait for C');
        assert.eq(stdout, '', 'exit');
    }),
    run('throw').then(({ code, stdout, stderr, time }) => {
        assert.eq(code, 1, 'throw: exit code');
        assert.eq(stdout, '', 'throw: no JS runs after C has returned');
        assert.ok(stderr.includes('main fails'), stderr);
        assert.ok(time > 1000, 'the program waits for C');
    }),
];

const errors = (await Promise.allSettled(checks)).filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message);

assert.eq(errors.length, 0, `${errors.length} of ${checks.length} failed\n${errors.join('\n')}`);
