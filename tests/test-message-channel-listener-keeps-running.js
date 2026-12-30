import assert from 'neko:assert';

// A port with a listener keeps the program running, also if it had none for a while.

const programs = {
    'onmessage set again': 'port1.onmessage = () => {}; port1.onmessage = null; port1.onmessage = () => {};',
    'one of two listeners removed': `
        const listener = () => {};

        port1.addEventListener('message', listener);
        port1.addEventListener('message', () => {});
        port1.start();
        port1.removeEventListener('message', listener);
    `,
    'listener added after start()': `
        port1.start();
        setTimeout(() => port1.addEventListener('message', () => {}), 20);
    `,
    'listener added after a message': `
        port1.start();
        port2.postMessage(1);
        setTimeout(() => port1.addEventListener('message', () => {}), 20);
    `,
};

await Promise.all(Object.entries(programs).map(async ([ name, code ]) => {
    const proc = neko.spawn([ neko.exePath, 'eval', `
        const { port1, port2 } = globalThis.channel = new MessageChannel();
        ${code}
        setTimeout(() => console.log('ready'), 40);
    ` ], { stdout: 'pipe', stderr: 'inherit' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
    let ended = false;
    const exit = proc.wait().finally(() => { ended = true; });
    const reader = proc.stdout.getReader();
    const { value } = await reader.read();

    assert.eq(new TextDecoder().decode(value).trim(), 'ready', `${name}: output`);
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.eq(ended, false, `${name}: still running`);
    proc.kill('SIGKILL');
    await exit;
    clearTimeout(watchdog);
}));
