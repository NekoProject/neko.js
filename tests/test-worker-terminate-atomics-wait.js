// terminate() ends an Atomics.wait() of the worker, and nothing in the worker runs after it.
// Another worker that waits at the same address goes on waiting.
import assert from 'neko:assert';

const ran = new Int32Array(new SharedArrayBuffer(4));
const shared = new Int32Array(new SharedArrayBuffer(4));

async function start(source) {
    const url = URL.createObjectURL(new Blob([ `onmessage = ({ data: { ran, shared } }) => { ${source} };` ]));
    const w = new Worker(url);

    URL.revokeObjectURL(url);
    w.onerror = e => assert.fail(`error event: ${e.message}`);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ ran, shared });
    });
    // The worker has posted its message just before it waits.
    await new Promise(resolve => setTimeout(resolve, 30));

    return w;
}

const wait = (args, more = '') => `
    postMessage('ready');
    ${more}
    try {
        Atomics.wait(${args});
        ran[0] = 1;
    } catch {
        ran[0] = 2;
    } finally {
        ran[0] = 3;
    }
`;

for (const source of [
    wait('shared, 0, 0'),
    wait('shared, 0, 0, 60000'),
    wait('new BigInt64Array(new SharedArrayBuffer(8)), 0, 0n'),
    // A worker that waits, with another one inside that waits too.
    `const w = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(wait('new Int32Array(new SharedArrayBuffer(4)), 0, 0'))} ])));
     w.onmessage = () => { ${wait('shared, 0, 0')} };`,
]) {
    const w = await start(source);
    const begin = performance.now();

    w.terminate();
    assert.ok(performance.now() - begin < 10000, 'terminate() does not wait for the timeout');
    assert.eq(ran[0], 0, 'nothing runs after the wait');
}

{
    const source = 'postMessage("ready"); postMessage(Atomics.wait(shared, 0, 0));';
    const terminated = await start(source);
    const waiting = await start(source);
    const result = new Promise(resolve => {
        waiting.onmessage = e => resolve(e.data);
    });

    terminated.terminate();
    assert.eq(Atomics.notify(shared, 0), 1, 'only the other worker still waits');
    assert.eq(await result, 'ok');
    waiting.terminate();
}

{
    // An uncaught error in the parent stops the worker as well.
    const code = `
        const w = new Worker(URL.createObjectURL(new Blob([
            'postMessage(1); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);'
        ])));
        w.onmessage = () => setTimeout(() => { throw new Error('boom'); }, 30);
    `;
    const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'ignore', stderr: 'pipe' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 60000 : 10000);
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    clearTimeout(watchdog);
    assert.eq(status.exit_status, 1, 'the program ends');
    assert.ok(stderr.includes('boom') && !stderr.includes('interrupted'), 'only the error is reported');
}
