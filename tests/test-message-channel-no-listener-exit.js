import assert from 'neko:assert';

// As in Node.js, a started port only keeps the program running while something listens for
// its messages.

const programs = {
    'onmessage set to null': 'port1.onmessage = () => {}; port1.onmessage = null;',
    'onmessage was never a function': 'port1.onmessage = null;',
    'listener removed': `
        const listener = () => {};

        port1.addEventListener('message', listener);
        port1.start();
        port1.removeEventListener('message', listener);
    `,
    'listener that runs once': `
        port1.addEventListener('message', () => {}, { once: true });
        port1.start();
        port2.postMessage(1);
    `,
    'listener removed by its signal': `
        const controller = new AbortController();

        port1.addEventListener('message', () => {}, { signal: controller.signal });
        port1.start();
        setTimeout(() => controller.abort(), 20);
    `,
    'start() without a listener': 'port1.start();',
    'start() after the listener was removed': 'port1.onmessage = () => {}; port1.onmessage = null; port1.start();',
    'messages wait': 'port1.onmessage = () => {}; port1.onmessage = null; port2.postMessage(1);',
    'port in a Worker': `
        const worker = new Worker(URL.createObjectURL(new Blob([ \`
            onmessage = ({ data: port }) => {
                onmessage = null;
                port.onmessage = () => { port.onmessage = null; };
            };
        \` ])));

        worker.postMessage(port1, [ port1 ]);
        port2.postMessage(1);
    `,
};

await Promise.all(Object.entries(programs).map(async ([ name, code ]) => {
    const proc = neko.spawn([ neko.exePath, 'eval', `
        // Without a reference, the ports could be closed by the garbage collector.
        const { port1, port2 } = globalThis.channel = new MessageChannel();
        ${code}
        console.log('done');
    ` ], { stdout: 'pipe', stderr: 'inherit' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    clearTimeout(watchdog);
    assert.eq(stdout.trim(), 'done', `${name}: output`);
    assert.eq(status.term_signal, null, `${name}: exits by itself`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}));
