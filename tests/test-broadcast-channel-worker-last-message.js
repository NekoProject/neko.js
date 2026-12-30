import assert from 'neko:assert';

// What a Worker broadcasts before it ends reaches the main program, also if that is busy with
// another message until the Worker has ended.

const script = `
    const channel = new BroadcastChannel('results');
    const busy = new Int32Array(new SharedArrayBuffer(4));

    postMessage(busy);
    Atomics.wait(busy, 0, 0);
    channel.postMessage('result');
    channel.close();
`;
const proc = neko.spawn([ neko.exePath, 'eval', `
    const channel = new BroadcastChannel('results');
    const worker = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(script)} ])));

    channel.onmessage = event => {
        console.log(event.data);
        channel.close();
        worker.terminate();
    };
    worker.onmessage = ({ data: busy }) => {
        Atomics.store(busy, 0, 1);
        Atomics.notify(busy, 0);

        const start = performance.now();

        while (performance.now() - start < 200);
    };
` ], { stdout: 'pipe', stderr: 'inherit' });
const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

clearTimeout(watchdog);
assert.eq(stdout.trim(), 'result');
assert.eq(status.term_signal, null, 'exits by itself');
assert.eq(status.exit_status, 0);
