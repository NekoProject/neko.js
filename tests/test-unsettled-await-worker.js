import assert from 'neko:assert';
import path from 'neko:path';

// As in Node.js, a Worker that ends at a top-level await that nothing can settle leaves a warning,
// and the program goes on.

const helper = name => path.join(import.meta.dirname, 'helpers', name);
const warning = name => `Warning: Detected unsettled top-level await in ${name}`;
const start = file => `new Worker(${JSON.stringify(file)}).onmessage = event => console.log(event.data)`;

async function check(name, args, { stdout, stderr }) {
    const proc = neko.spawn([ neko.exePath, ...args ], { stdout: 'pipe', stderr: 'pipe' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    const [ status, out, err ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    clearTimeout(watchdog);
    assert.eq(status.term_signal, null, `${name}: exits by itself`);
    assert.eq(err.trim(), stderr, `${name}: stderr`);
    assert.eq(out.trim(), stdout, `${name}: stdout`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-unsettled-await-XXXXXX'));

try {
    const preload = path.join(dir, 'preload.js');

    // Only in the Worker: the main program must get to start it.
    await neko.writeFile(preload, 'if (globalThis.postMessage) { await new Promise(() => {}); }');

    const closes = path.join(dir, 'closes.js');

    await neko.writeFile(closes, 'setTimeout(() => self.close(), 1); await new Promise(() => {});');

    const exits = path.join(dir, 'exits.js');

    await neko.writeFile(exits, 'setTimeout(() => neko.exit(0), 1); await new Promise(() => {});');

    await Promise.all([
        check('module', [ 'eval', start(helper('unsettled-await.js')) ], {
            stdout: 'entered',
            stderr: warning(helper('unsettled-await.js')),
        }),
        check('preload', [ '--preload', preload, 'eval', start(helper('hello.js')) ], {
            stdout: '',
            stderr: warning(preload),
        }),
        check('self.close()', [ 'eval', start(closes) ], { stdout: '', stderr: '' }),
        check('neko.exit()', [ 'eval', start(exits) ], { stdout: '', stderr: '' }),
        check('terminate()', [ 'eval', `
            const worker = new Worker(${JSON.stringify(helper('unsettled-await-exit.js'))});
            worker.terminate();
        ` ], { stdout: '', stderr: '' }),
    ]);
} finally {
    await neko.remove(dir, { recursive: true });
}
