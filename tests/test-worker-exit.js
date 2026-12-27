// neko.exit() in a worker ends only that worker, and at once: nothing after it runs, wherever
// it is called. What the worker posted before still arrives, and there is no error event.
import assert from 'neko:assert';

const cases = {
    'top level': 'neko.exit(7);',
    'try': 'try { neko.exit(7); } catch { ran[0] = 1; } finally { ran[0] = 2; }',
    'async function': '(async () => { try { neko.exit(7); } finally { ran[0] = 1; } })().catch(() => { ran[0] = 2; });',
    'Promise constructor': 'new Promise(() => neko.exit(7)).catch(() => { ran[0] = 1; });',
    'microtask': 'queueMicrotask(() => { ran[0] = 1; }); neko.exit(7);',
    'getter': 'JSON.stringify({ get x() { neko.exit(7); } });',
    'callback of a built-in': '[ 2, 1 ].sort(() => neko.exit(7));',
    'iterator': 'new Map((function* () { try { yield neko.exit(7); } finally { ran[0] = 1; } })());',
    'Error.prepareStackTrace': 'Error.prepareStackTrace = () => { ran[0] = 1; }; neko.exit(7);',
    'pending rejection': 'Promise.reject(new Error("pending")); neko.exit(7);',
    'other worker inside': `
        new Worker(URL.createObjectURL(new Blob([ 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);' ])));
        neko.exit(7);`,
};

for (const [ name, source ] of Object.entries(cases)) {
    // In a process of its own, as the whole program used to end.
    const code = `
        const w = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(`onmessage = ({ data: ran }) => {
            postMessage('before');
            ${source}
            ran[0] = 3;
        };`)} ])));
        const ran = new Int32Array(new SharedArrayBuffer(4));
        w.onerror = e => console.log('error', e.message);
        w.onmessage = e => {
            console.log(e.data);
            // The program ends by itself after this, so the worker is gone.
            setTimeout(() => console.log('ran', ran[0]), 100);
        };
        w.postMessage(ran);
    `;
    const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe', stderr: 'pipe' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 60000 : 10000);
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    clearTimeout(watchdog);
    assert.eq(status.exit_status, 0, `${name}: the program goes on`);
    assert.equal(stdout.trim().split('\n'), [ 'before', 'ran 0' ], name);
    assert.eq(stderr, '', `${name}: nothing on stderr`);
}
