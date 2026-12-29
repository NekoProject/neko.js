import assert from 'neko:assert';

// A port that listens keeps the program running, but only while the other port can still
// send something.

const programs = {
    'closed after the last message': `
        port2.onmessage = e => console.log(e.data);
        port1.postMessage('done');
        port1.close();
    `,
    'closed while waiting': `
        const received = new Promise(resolve => { port2.onmessage = e => resolve(e.data); });
        port1.postMessage('done');
        received.then(data => { console.log(data); port1.close(); });
    `,
    'closed before the other one is started': `
        port1.close();
        setTimeout(() => { port2.onmessage = () => {}; console.log('done'); }, 20);
    `,
};

await Promise.all(Object.entries(programs).map(async ([ name, code ]) => {
    const proc = neko.spawn([
        neko.exePath, 'eval', `const { port1, port2 } = new MessageChannel(); ${code}`
    ], { stdout: 'pipe', stderr: 'inherit' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    clearTimeout(watchdog);
    assert.eq(stdout.trim(), 'done', `${name}: output`);
    assert.eq(status.term_signal, null, `${name}: exits by itself`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}));
