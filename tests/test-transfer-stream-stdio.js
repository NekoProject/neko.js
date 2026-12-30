import assert from 'neko:assert';

// A Worker can copy the stdin of the program to its stdout.

const proc = neko.spawn([ neko.exePath, 'eval', `
    const worker = new Worker(URL.createObjectURL(new Blob([ \`
        self.onmessage = async ({ data: { stdin, stdout } }) => {
            await stdin.pipeTo(stdout);
            self.postMessage('done');
        };
    \` ])));

    worker.onmessage = () => worker.terminate();
    worker.postMessage({ stdin: neko.stdin, stdout: neko.stdout }, [ neko.stdin, neko.stdout ]);
` ], { stdin: 'pipe', stdout: 'pipe' });
const text = 'some text\n'.repeat(20000);
const writer = proc.stdin.getWriter();
const [ stdout ] = await Promise.all([
    proc.stdout.text(),
    writer.write(new TextEncoder().encode(text)).then(() => writer.close())
]);

assert.eq(stdout, text);
assert.eq((await proc.wait()).exit_status, 0);
