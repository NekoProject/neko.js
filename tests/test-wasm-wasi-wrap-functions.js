// JS functions can stand between a module and the functions on `wasiImport`, for some of them or
// for all. The module gets the same results as without them (NJS-506).

import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

import { newForwarding, wrapFunctions } from './helpers/wasi-forwarding-module.js';

import bytes from './wasi/test.wasm' with { type: 'bytes' };

const { Instance } = WebAssembly;

const EBADF = 8;
const PAGE = 65536;
const version = 'wasi_snapshot_preview1';
const args = [ 'a', 'bcd' ];

// A program that reads a file.
{
    const program = new WebAssembly.Module(bytes);
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'test-wasi-wrap-XXXXXX'));

    async function cat(names, file = 'file') {
        const out = path.join(dir, 'out');
        const f = await neko.open(out, 'w');
        const fd = f.fileno();
        const wasi = new WASI({
            version,
            args: [ 'test.wasm', 'cat', `/data/${file}` ],
            preopens: { '/data': dir },
            stdout: fd,
            stderr: fd,
        });
        const calls = [];
        const instance = new Instance(program, { [version]: wrapFunctions(wasi.wasiImport, names, calls) });
        const code = wasi.start(instance);

        await f.close();

        return { code, output: new TextDecoder().decode(await neko.readFile(out)), calls: new Set(calls) };
    }

    try {
        await neko.writeFile(path.join(dir, 'file'), 'Hello');

        // With only some of them, WAMR and JS have to use the same open files.
        for (const names of [ [], undefined, [ 'path_open' ], [ 'fd_read' ] ]) {
            const { code, output, calls } = await cat(names);
            const what = `wrapped: ${names ? names.join() || 'none' : 'all'}`;

            assert.eq(code, 0, what);
            assert.ok(output.endsWith('48 65 6c 6c 6f \n=== done ===\n'), `${what}, the file in hexadecimal: ${output}`);
            for (const name of names ?? [ 'path_open', 'fd_read', 'fd_write' ]) {
                assert.ok(calls.has(name), `${what}, ${name} was called`);
            }
        }

        assert.eq((await cat([], 'missing')).code, 1);

        const { code, output, calls } = await cat(undefined, 'missing');

        assert.eq(code, 1, 'the exit code of a program whose proc_exit() is wrapped');
        assert.ok(output.includes('Cannot open'), output);
        assert.ok(calls.has('proc_exit'));
    } finally {
        await neko.remove(dir);
    }
}

const module = newForwarding({ args_sizes_get: 'ii:i', fd_close: 'i:i' });
const sizes = (instance, address) => [ ...new Uint32Array(instance.exports.memory.buffer, address, 2) ];

for (const names of [ [], undefined ]) {
    const what = names ? 'direct' : 'wrapped';
    const wasi = new WASI({ version, args });
    const instance = new Instance(module, { [version]: wrapFunctions(wasi.wasiImport, names) });
    const { args_sizes_get, fd_close, memory } = instance.exports;

    wasi.initialize(instance);
    assert.eq(fd_close(-1), EBADF, `${what}: fd_close(-1)`);

    memory.grow(1);
    assert.eq(args_sizes_get(PAGE + 8, PAGE + 12), 0, `${what}: a result in a new page`);
    assert.eq(sizes(instance, PAGE + 8), [ 2, 6 ], what);
    assert.eq(wasi.wasiImport.args_sizes_get(PAGE + 16, PAGE + 20), 0, `${what}: the same from JS`);
    assert.eq(sizes(instance, PAGE + 16), [ 2, 6 ], what);
}

// As in Node.js, the results go to the instance that was started, whichever one calls.
{
    const wasi = new WASI({ version, args });
    const imports = { [version]: wrapFunctions(wasi.wasiImport) };
    const started = new Instance(module, imports);
    const other = new Instance(module, imports);

    wasi.initialize(started);
    assert.eq(other.exports.args_sizes_get(8, 12), 0);
    assert.eq(sizes(started, 8), [ 2, 6 ]);
    assert.eq(sizes(other, 8), [ 0, 0 ]);
}

// The WASI object, the instance and the functions around those of WASI refer to each other.
{
    const rounds = 20;
    let freed = 0;
    const registry = new FinalizationRegistry(() => {
        freed++;
    });

    for (const names of [ undefined, [ 'fd_close' ] ]) {
        for (let i = 0; i < rounds; i++) {
            (() => {
                const wasi = new WASI({ version, args });
                const instance = new Instance(module, { [version]: wrapFunctions(wasi.wasiImport, names) });

                wasi.initialize(instance);
                instance.exports.fd_close(77);
                registry.register(wasi, null);
                registry.register(instance.exports.memory, null);
            })();
        }
    }

    neko.engine.gc.run();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.eq(freed, 4 * rounds, 'all of them are collected');
}
