// With returnOnExit: false the exit of a WASI program ends only the worker that it runs in.
import assert from 'neko:assert';
import path from 'neko:path';

const url = URL.createObjectURL(new Blob([ `
    import { WASI } from 'neko:wasi';

    onmessage = ({ data: { bytes, fd, ran } }) => {
        const wasi = new WASI({
            version: 'wasi_snapshot_preview1',
            args: [ 'test.wasm', 'cat', '/nonexistent' ],
            stdout: fd,
            stderr: fd,
            returnOnExit: false
        });
        const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), wasi.getImportObject());

        postMessage('start');
        wasi.start(instance);
        ran[0] = 1;
    };
` ]));
const tmpDir = await neko.makeTempDir('test-wasi-exit-XXXXXX');
const out = await neko.open(path.join(tmpDir, 'out.txt'), 'w');
const bytes = await neko.readFile(path.join(import.meta.dirname, 'wasi', 'test.wasm'));
const ran = new Int32Array(new SharedArrayBuffer(4));
const w = new Worker(url);

URL.revokeObjectURL(url);
w.onerror = e => assert.fail(`error event: ${e.message}`);
await new Promise(resolve => {
    w.onmessage = resolve;
    w.postMessage({ bytes, fd: out.fileno(), ran });
});
await new Promise(resolve => setTimeout(resolve, 200));
await out.close();
await neko.remove(tmpDir);
assert.eq(ran[0], 0, 'start() does not return');
