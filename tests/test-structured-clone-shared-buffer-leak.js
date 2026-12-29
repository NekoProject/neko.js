import assert from 'neko:assert';

// A copy that fails frees its list of the SharedArrayBuffers. A leaked list takes at least 16 KB here, so the
// leaks of either function alone would exceed the memory limit.

// Too slow under GC stress, which makes no difference to the list.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const MB = 1024 * 1024;
const FAILURES = 600;

const program = `
    const value = [ Array.from({ length: 2000 }, () => new SharedArrayBuffer(8)), () => {} ];
    const { port1, port2 } = new MessageChannel();
    const errors = { structuredClone: 0, postMessage: 0 };

    for (let i = 0; i < ${FAILURES}; i++) {
        try {
            structuredClone(value);
        } catch (e) {
            errors.structuredClone += e.name === 'DataCloneError';
        }

        try {
            port1.postMessage(value);
        } catch (e) {
            errors.postMessage += e.name === 'DataCloneError';
        }
    }

    port1.close();
    port2.close();
    console.log(JSON.stringify(errors));
`;

const proc = neko.spawn([ neko.exePath, '--memory-limit', `${8 * MB}`, 'eval', program ], {
    stdout: 'pipe',
    stderr: 'pipe'
});
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(stderr, '', 'the program does not run out of memory');
assert.eq(status.exit_status, 0, 'the program ends normally');
assert.eq(JSON.parse(stdout), { structuredClone: FAILURES, postMessage: FAILURES }, 'every copy fails');
