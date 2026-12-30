import { WASI } from 'neko:wasi';

const { Instance, Module, Table } = WebAssembly;

// path_symlink() has one of the largest frames of all WASI functions. It fails here, because
// descriptor 0 is no directory.
// (module (type $symlink (func (param i32 i32 i32 i32 i32) (result i32)))
//         (type $number (func (result i32)))
//         (import "wasi_snapshot_preview1" "path_symlink" (func $symlink (type $symlink)))
//         (import "env" "t" (table $t 2 funcref))
//         (import "env" "other" (global $other i32))
//         (memory (export "memory") 1)
//         (func (export "callOther") (type $number)
//             (drop (call $symlink
//                 (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 0)))
//             (call_indirect $t (type $number) (global.get $other))))
const module = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 2, 96, 5, 127, 127, 127, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 62, 3, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101,
    118, 105, 101, 119, 49, 12, 112, 97, 116, 104, 95, 115, 121, 109, 108, 105, 110, 107, 0, 0, 3,
    101, 110, 118, 1, 116, 1, 112, 0, 2, 3, 101, 110, 118, 5, 111, 116, 104, 101, 114, 3, 127, 0,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 22, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 9, 99, 97, 108, 108, 79, 116, 104, 101, 114,
    0, 1,
    10, 22, 1, 20, 0, 65, 0, 65, 0, 65, 0, 65, 0, 65, 0, 16, 0, 26, 35, 0, 17, 1, 0, 11,
]));

/**
 * Lets two instances call each other endlessly, from JS recursions of 0 to 63 calls. Each of
 * these moves the end of the native stack to another place of the frames of the interpreter.
 *
 * @returns {string[]} the names of all errors
 */
export function overflow() {
    const t = new Table({ element: 'anyfunc', initial: 2 });
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const [ first, second ] = [ 1, 0 ].map(
        other => new Instance(module, { ...wasi.getImportObject(), env: { t, other } }).exports.callOther);
    const from = depth => (depth > 0 ? from(depth - 1) + 0 : first());
    const names = [];

    t.set(0, first);
    t.set(1, second);

    for (let depth = 0; depth < 64; depth++) {
        try {
            from(depth);
        } catch (e) {
            names.push(e.name);
        }
    }

    return names;
}
