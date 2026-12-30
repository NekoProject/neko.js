import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// What was sent to the original stream arrives before the program ends. A program goes on while it
// waits for the other side, but not for a stream that isn't used.

const setup = `
    const transfer = stream => structuredClone(stream, { transfer: [ stream ] });
    const source = new ReadableStream({ cancel(reason) { console.log('cancel', reason); } });
    const sink = new WritableStream({
        write(chunk) { console.log('write', chunk); },
        close() { console.log('close'); },
        abort(reason) { console.log('abort', reason); }
    });
`;

const programs = {
    'write() and close()': [ `
        const writer = transfer(sink).getWriter();

        writer.write('a');
        writer.write('b');
        writer.close();
    `, 'write a\nwrite b\nclose' ],
    'write() without close()': [ `
        transfer(sink).getWriter().write('a');
    `, 'write a' ],
    'cancel()': [ `
        transfer(source).cancel('reason');
    `, 'cancel reason' ],
    'abort()': [ `
        transfer(sink).abort('reason');
    `, 'abort reason' ],
    'cancel() in beforeunload': [ `
        const copy = transfer(source);

        addEventListener('beforeunload', event => {
            event.preventDefault();
            copy.cancel('reason');
        }, { once: true });
    `, 'cancel reason' ],
    'nothing is used': [ `
        globalThis.streams = [ source, sink, new TransformStream() ];
        globalThis.copies = streams.map(transfer);
        globalThis.channel = new MessageChannel();

        const another = new ReadableStream();

        channel.port1.postMessage(another, [ another ]);
        console.log('end');
    `, 'end' ],
};

await Promise.all(Object.entries(programs).map(async ([ name, [ code, expected ] ]) => {
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `${setup} ${code}` ]);

    assert.eq(stdout.replaceAll('\r', ''), expected, `${name}: ${stderr}`);
    assert.eq(status.term_signal, null, `${name}: exits by itself`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}));

const waiting = {
    'read()': 'transfer(source).getReader().read();',
    'write()': `
        const writer = transfer(new WritableStream({ write: () => new Promise(() => {}) })).getWriter();

        for (let i = 0; i < 5; i++) {
            writer.write(i);
        }
    `,
};

await Promise.all(Object.entries(waiting).map(async ([ name, code ]) => {
    const proc = neko.spawn([ neko.exePath, 'eval', `${setup} ${code} console.log('waiting');` ], { stdout: 'pipe' });
    const ended = proc.wait().then(() => true);

    await proc.stdout.getReader().read();
    assert.ok(!await Promise.race([ ended, new Promise(resolve => setTimeout(resolve, 500, false)) ]), name);
    proc.kill('SIGKILL');
    await ended;
}));
