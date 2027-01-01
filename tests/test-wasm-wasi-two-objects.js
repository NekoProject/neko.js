// An instance can use functions of several WASI objects (NJS-506). Each one runs with the options of
// its own object: with those of another one it could do more than the program allows (NJS-434).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "args_sizes_get" (func $args (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "fd_prestat_get" (func $prestat (param i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (func (export "args") (result i32)
//             (drop (call $args (i32.const 0) (i32.const 4))) (i32.load8_u (i32.const 0)))
//         (func (export "prestat") (result i32) (call $prestat (i32.const 3) (i32.const 8))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 81, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 14, 97, 114, 103, 115, 95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 22,
    119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119,
    49, 14, 102, 100, 95, 112, 114, 101, 115, 116, 97, 116, 95, 103, 101, 116, 0, 0,
    3, 3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 27, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 4, 97, 114, 103, 115, 0, 2, 7, 112, 114, 101, 115,
    116, 97, 116, 0, 3,
    10, 25, 2, 14, 0, 65, 0, 65, 4, 16, 0, 26, 65, 0, 45, 0, 0, 11, 8, 0, 65, 3, 65, 8, 16, 1, 11,
]));

const version = 'wasi_snapshot_preview1';
const EBADF = 8;
const wide = new WASI({ version, args: [ 'a', 'b' ], preopens: { '/': import.meta.dirname } });
const narrow = new WASI({ version, args: [ 'a' ] });
const newInstance = (args, prestat) => new Instance(module, {
    [version]: {
        args_sizes_get: args.wasiImport.args_sizes_get,
        fd_prestat_get: prestat.wasiImport.fd_prestat_get,
    }
});

{
    const instance = newInstance(wide, narrow);
    const { exports } = instance;

    assert.eq(exports.args(), 2);
    assert.throws(exports.prestat, /^Error: wasi\.start\(\) or/, 'not with the directory of `wide`');
    narrow.initialize(instance);
    assert.eq(exports.prestat(), EBADF, 'with the options of `narrow`');
}

assert.eq(newInstance(wide, wide).exports.prestat(), 0);
assert.eq(newInstance(narrow, narrow).exports.prestat(), EBADF);
