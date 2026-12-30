import assert from 'neko:assert';
import path from 'neko:path';

// A Worker can talk to a process that the main thread has started.

const cat = [ neko.exePath, 'eval', 'await neko.stdin.pipeTo(neko.stdout);' ];
const options = { stdin: 'pipe', stdout: 'pipe' };

{
    const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'transfer-stream-worker.js'));
    const proc = neko.spawn(cat, options);
    const text = 'some text\n'.repeat(20000);
    const answer = new Promise(resolve => {
        worker.onmessage = ({ data }) => resolve(data);
    });

    worker.postMessage({ writable: proc.stdin, readable: proc.stdout, text }, [ proc.stdin, proc.stdout ]);
    assert.eq(await answer, text);
    assert.eq((await proc.wait()).exit_status, 0);
    worker.terminate();
}

// The Worker gets both streams, but uses only one. Collecting the other one must not close the pipe,
// or the process could not write any more.
{
    const worker = new Worker(URL.createObjectURL(new Blob([ `
        self.onmessage = async ({ data }) => {
            const writer = data.stdin.getWriter();

            data = null;

            for (let i = 0; i < 5; i++) {
                await writer.write(new TextEncoder().encode('line\\n'));
                neko.engine.gc.run();
                await new Promise(resolve => setTimeout(resolve, 10));
            }

            await writer.close();
        };
    ` ])));
    const proc = neko.spawn(cat, options);
    const collect = setInterval(() => neko.engine.gc.run(), 5);

    worker.postMessage({ stdin: proc.stdin, stdout: proc.stdout }, [ proc.stdin, proc.stdout ]);

    const status = await proc.wait();

    clearInterval(collect);
    worker.terminate();
    assert.eq(status.term_signal, null);
    assert.eq(status.exit_status, 0);
}
