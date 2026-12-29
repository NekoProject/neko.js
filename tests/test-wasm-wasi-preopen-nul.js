// The program would get the directory before the null byte.
import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

import bytes from './wasi/test.wasm' with { type: 'bytes' };

const dir = path.join(import.meta.dirname, 'wasi');
const module = new WebAssembly.Module(bytes);
const wasi = new WASI({ version: 'wasi_snapshot_preview1', args: [ 'test.wasm' ], preopens: { '/data': `${dir}\0.png` } });

assert.throws(() => new WebAssembly.Instance(module, wasi.getImportObject()), TypeError);
