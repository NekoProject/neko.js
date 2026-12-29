// terminate() stops WebAssembly code that never returns, and no JS of the worker runs after it.
import assert from 'neko:assert';

const modules = {
    // (module (func (export "br") (loop (br 0)))
    //         (func (export "br_if") (loop (br_if 0 (i32.const 1))))
    //         (func (export "br_table") (loop (br_table 0 0 (i32.const 0))))
    //         (func $recursion (export "recursion") (param i32)
    //             (if (local.get 0) (then
    //                 (call $recursion (i32.sub (local.get 0) (i32.const 1)))
    //                 (call $recursion (i32.sub (local.get 0) (i32.const 1)))))))
    endless: new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 8, 2, 96, 0, 0, 96, 1, 127, 0,
        3, 5, 4, 0, 0, 0, 1,
        7, 37, 4, 2, 98, 114, 0, 0, 5, 98, 114, 95, 105, 102, 0, 1, 8, 98, 114, 95, 116, 97, 98, 108, 101, 0, 2, 9,
        114, 101, 99, 117, 114, 115, 105, 111, 110, 0, 3,
        10, 53, 4, 7, 0, 3, 64, 12, 0, 11, 11, 9, 0, 3, 64, 65, 1, 13, 0, 11, 11, 11, 0, 3, 64, 65, 0, 14,
        1, 0, 0, 11, 11, 21, 0, 32, 0, 4, 64, 32, 0, 65, 1, 107, 16, 3, 32, 0, 65, 1, 107, 16, 3, 11, 11,
    ]),
    // (module (func $f (loop (br 0))) (start $f))
    start: new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        3, 2, 1, 0,
        8, 1, 0,
        10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11,
    ]),
    // (module (import "m" "f" (func $f)) (func (export "call") (call $f)))
    caller: new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        2, 7, 1, 1, 109, 1, 102, 0, 0,
        3, 2, 1, 0,
        7, 8, 1, 4, 99, 97, 108, 108, 0, 1,
        10, 6, 1, 4, 0, 16, 0, 11,
    ]),
    // (module (memory (export "memory") 1) (func (export "_start") (loop (br 0))))
    program: new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        3, 2, 1, 0,
        5, 3, 1, 0, 1,
        7, 19, 2, 6, 95, 115, 116, 97, 114, 116, 0, 0, 6, 109, 101, 109, 111, 114, 121, 2, 0,
        10, 9, 1, 7, 0, 3, 64, 12, 0, 11, 11,
    ]),
};

const mark = code => `try { ${code} ran[0] = 1; } catch { ran[0] = 2; } finally { ran[0] = 3; }`;

for (const code of [
    mark('endless.br();'),
    mark('endless.br_if();'),
    mark('endless.br_table();'),
    // Not endless, but it makes 2 ** 61 calls.
    mark('endless.recursion(60);'),
    mark('instantiate(modules.start);'),
    mark('wasi.start(instantiate(modules.program, wasi.getImportObject()));'),
    // The loop runs in a function of another instance.
    mark('instantiate(modules.caller, { m: { f: endless.br } }).exports.call();'),
    // The abort goes through JS and through WebAssembly code again.
    mark(`instantiate(modules.caller, { m: { f() { ${mark('endless.br();')} } } }).exports.call();`),
]) {
    const url = URL.createObjectURL(new Blob([ `
        import { WASI } from 'neko:wasi';

        const instantiate = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports);
        const wasi = new WASI({ version: 'wasi_snapshot_preview1' });

        onmessage = ({ data: { modules, ran } }) => {
            const endless = instantiate(modules.endless).exports;

            postMessage('ready');
            ${code}
        };
    ` ]));
    const w = new Worker(url);
    const ran = new Int32Array(new SharedArrayBuffer(4));

    URL.revokeObjectURL(url);
    w.onerror = e => assert.fail(`error event: ${e.message}`);
    await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ modules, ran });
    });
    // The worker has posted its message just before the call.
    await new Promise(resolve => setTimeout(resolve, 30));

    // Without the abort this never returns.
    w.terminate();
    assert.eq(Atomics.load(ran, 0), 0, code);
}
