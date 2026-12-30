import assert from 'neko:assert';

// As in Node.js, an open BroadcastChannel keeps a Worker running until it is closed. The main
// program is different: see test-broadcast-channel-no-loop-alive.js.

const script = `
    const channel = new BroadcastChannel('tasks');

    channel.onmessage = event => {
        postMessage('got ' + event.data);
        channel.close();
    };
    postMessage('ready');
`;
const proc = neko.spawn([ neko.exePath, 'eval', `
    const channel = new BroadcastChannel('tasks');
    const worker = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(script)} ])));

    worker.onmessage = event => {
        console.log(event.data);

        if (event.data === 'ready') {
            setTimeout(() => channel.postMessage('task'), 200);
        }
    };
` ], { stdout: 'pipe', stderr: 'inherit' });
const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

clearTimeout(watchdog);
assert.eq(stdout.trim().split(/\r?\n/), [ 'ready', 'got task' ]);
assert.eq(status.term_signal, null, 'exits by itself once the channel is closed');
assert.eq(status.exit_status, 0);
