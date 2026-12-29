// Modules for the tests of proc_exit().

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];
const newModule = (...sections) => new WebAssembly.Module(new Uint8Array([ 0, 97, 115, 109, 1, 0, 0, 0,
    ...sections.flat() ]));

// (module
//   (import "wasi_snapshot_preview1" "proc_exit" (func $proc_exit (param i32)))
//   (import "env" "callback" (func $callback))
//   (table (export "table") 1 funcref)
//   (memory (export "memory") 1)
//   (func $exit (export "<exitName>") (call $proc_exit (i32.const 3)))
//   (func (export "<callName>") (call $callback))
//   (start $exit)                                                          ;; if startFunction
//   (elem (i32.const 0) $exit))
export function newExiting({ exitName = 'exit', callName = 'call', startFunction = false } = {}) {
    return newModule(
        section(1, [ 2, 96, 0, 0, 96, 1, 127, 0 ]),
        section(2, [ 2, ...string('wasi_snapshot_preview1'), ...string('proc_exit'), 0, 1,
            ...string('env'), ...string('callback'), 0, 0 ]),
        section(3, [ 2, 0, 0 ]),
        section(4, [ 1, 112, 0, 1 ]),
        section(5, [ 1, 0, 1 ]),
        section(7, [ 4, ...string('table'), 1, 0, ...string('memory'), 2, 0,
            ...string(exitName), 0, 2, ...string(callName), 0, 3 ]),
        startFunction ? section(8, [ 2 ]) : [],
        section(9, [ 1, 0, 65, 0, 11, 1, 2 ]),
        section(10, [ 2, 6, 0, 65, 3, 16, 0, 11, 4, 0, 16, 1, 11 ]),
    );
}

// (module
//   (import "env" "table" (table 1 funcref))
//   (memory (export "memory") 1)
//   (func (export "<name>") (call_indirect (i32.const 0))))
export function newCaller(name) {
    return newModule(
        section(1, [ 1, 96, 0, 0 ]),
        section(2, [ 1, ...string('env'), ...string('table'), 1, 112, 0, 1 ]),
        section(3, [ 1, 0 ]),
        section(5, [ 1, 0, 1 ]),
        section(7, [ 2, ...string('memory'), 2, 0, ...string(name), 0, 0 ]),
        section(10, [ 1, 7, 0, 65, 0, 17, 0, 0, 11 ]),
    );
}
