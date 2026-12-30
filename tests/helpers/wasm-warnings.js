// Loads modules that WAMR has something to say about, see test-wasm-no-log.js.

import { WASI } from 'neko:wasi';

const { Instance, Module, validate } = WebAssembly;
const text = s => [ s.length, ...new TextEncoder().encode(s) ];
const section = (id, ...bytes) => [ id, bytes.length, ...bytes ];

// (module (import NS NAME (func (param TYPE...)))
//         (memory (export "memory") 1))
const newBytes = (ns, name, ...types) => new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, 1, 96, types.length, ...types, 0),
    ...section(2, 1, ...text(ns), ...text(name), 0, 0),
    ...section(5, 1, 0, 1),
    ...section(7, 1, ...text('memory'), 2, 0),
]);
const I32 = 127;
const EXTERNREF = 111;

const wasi = new WASI({ version: 'wasi_snapshot_preview1' });

// Neither a command nor a reactor
const exit = newBytes('wasi_snapshot_preview1', 'proc_exit', I32);

console.log(validate(exit));
new Instance(new Module(exit), wasi.getImportObject());

// Not the type that the function has in WASI
new Instance(new Module(newBytes('wasi_snapshot_preview1', 'proc_exit', I32, I32)), wasi.getImportObject());

// A function that WAMR can't call by itself
new Instance(new Module(newBytes('env', 'f', EXTERNREF)), { env: { f() {} } });

// A name that WAMR doesn't support
try {
    new Module(newBytes('a\0b', 'f'));
} catch (e) {
    if (!(e instanceof WebAssembly.CompileError)) {
        throw e;
    }
}

console.log('end');
