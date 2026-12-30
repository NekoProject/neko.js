import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, the other side of a stream is not told that a Worker has ended. A read() that waits
// for it does not keep the program running.

const startWorker = 'const startWorker = code => new Worker(URL.createObjectURL(new Blob([ code ])));';

const programs = {
    'the Worker had the original': [ `
        const worker = startWorker(\`
            const stream = new ReadableStream({ start(controller) { controller.enqueue('chunk'); } });

            // The stream doesn't keep the Worker running.
            self.onmessage = () => {};
            self.postMessage(stream, [ stream ]);
        \`);

        worker.onmessage = async ({ data }) => {
            const reader = data.getReader();

            console.log((await reader.read()).value);
            reader.read().finally(() => console.log('settled'));
            reader.closed.finally(() => console.log('settled'));
            await worker.terminate();
            console.log('terminated');
        };
    `, 'chunk\nterminated' ],
    'the Worker had the copy': [ `
        const worker = startWorker(\`
            self.onmessage = async ({ data }) => {
                await data.getReader().read();
                self.postMessage('read');
            };
        \`);
        const stream = new ReadableStream({
            pull(controller) { controller.enqueue('chunk'); },
            cancel() { console.log('cancelled'); }
        });

        worker.postMessage(stream, [ stream ]);
        worker.onmessage = async () => {
            await worker.terminate();
            setTimeout(() => console.log('locked', stream.locked), 50);
        };
    `, 'locked true' ],
};

await Promise.all(Object.entries(programs).map(async ([ name, [ code, expected ] ]) => {
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `${startWorker} ${code}` ]);

    assert.eq(stdout.replaceAll('\r', ''), expected, `${name}: ${stderr}`);
    assert.eq(status.exit_status, 0, `${name}: exit code`);
}));
