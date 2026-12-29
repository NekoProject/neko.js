// A Worker that used neko.stdin, neko.stdout or neko.stderr leaves them open when it ends: they
// belong to the whole process. When they were files, the Worker closed them, and the next file
// or connection that was opened got what the program logged from then on.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const code = `
    const source = 'postMessage([ neko.stdin.type, neko.stdout.type, neko.stderr.type ]);';
    const worker = new Worker(URL.createObjectURL(new Blob([ source ])));
    const types = await new Promise(resolve => {
        worker.onmessage = e => resolve(e.data);
    });

    worker.terminate();

    // These would get the numbers of closed ones.
    const files = [];

    for (const name of [ 'a', 'b', 'c' ]) {
        files.push(await neko.open(neko.env.DIR + '/' + name, 'w'));
    }

    console.log(JSON.stringify({ types, reused: files.map(file => file.fileno()).filter(fd => fd <= 2) }));
    console.error('logged');
`;

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-worker-exit-stdio-XXXXXX'));

    try {
        const { status, stderr } = await runProgram([
            'sh', '-c', 'exec "$0" "$@" < /dev/null > "$DIR/out" 2> "$DIR/err"', neko.exePath, 'eval', code,
        ], { env: { DIR: dir } });
        const read = async name => new TextDecoder().decode(await neko.readFile(path.join(dir, name)));

        assert.eq(status.exit_status, 0, stderr);
        assert.eq(await read('a') + await read('b') + await read('c'), '', 'nothing is logged into another file');
        assert.deepEqual(JSON.parse(await read('out')), { types: [ 'file', 'file', 'file' ], reused: [] });
        assert.eq((await read('err')).trim(), 'logged');
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
