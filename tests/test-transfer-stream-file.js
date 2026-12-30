import assert from 'neko:assert';
import path from 'neko:path';

// A Worker can read and write a file that the main thread has opened.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'transfer-stream-worker.js'));
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-transfer-stream-XXXXXX'));
const file = path.join(dir, 'file.txt');
const text = 'some text\n'.repeat(20000);

function ask(message, transfer) {
    return new Promise(resolve => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.postMessage(message, transfer);
    });
}

try {
    const output = await neko.open(file, 'w');

    await ask({ writable: output.writable, text }, [ output.writable ]);

    // The Worker is done once it has sent everything. The stream is locked until the file is closed.
    while (output.writable.locked) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }

    const input = await neko.open(file, 'r');

    assert.eq(await ask({ readable: input.readable }, [ input.readable ]), text);
} finally {
    worker.terminate();
    await neko.remove(dir, { recursive: true });
}
