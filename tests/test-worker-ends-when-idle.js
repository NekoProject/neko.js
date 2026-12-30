import assert from 'neko:assert';

// As in Node.js, a Worker with nothing left to do ends, and no longer keeps the program running.

const scripts = {
    'no listener': 'postMessage("done")',
    'after a timer': 'setTimeout(() => postMessage("done"), 20)',
    'after a request': 'crypto.subtle.digest("SHA-256", new Uint8Array(1)).then(() => postMessage("done"))',
    'after a top-level await': 'await new Promise(resolve => setTimeout(resolve, 20)); postMessage("done")',
    'onmessage set to null': 'onmessage = () => {}; onmessage = null; postMessage("done")',
    'listener that runs once': 'addEventListener("message", () => postMessage("done"), { once: true })',
    'after its own Worker': `
        const inner = new Worker(URL.createObjectURL(new Blob([ 'postMessage(1)' ])));
        inner.onmessage = () => postMessage("done");
    `,
};

await Promise.all(Object.entries(scripts).map(async ([ name, script ]) => {
    const proc = neko.spawn([ neko.exePath, 'eval', `
        const worker = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(script)} ])));
        worker.onmessage = event => console.log(event.data);
        worker.postMessage(1);
    ` ], { stdout: 'pipe', stderr: 'inherit' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    clearTimeout(watchdog);
    assert.eq(stdout.trim(), 'done', `${name}: output`);
    assert.eq(status.term_signal, null, `${name}: exits by itself`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}));
