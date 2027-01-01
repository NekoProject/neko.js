// A module that lets JS call WASI functions through WebAssembly.

const VALUE_TYPES = { i: 127, I: 126, e: 111 };
const MEMORY = [ 6, ...new TextEncoder().encode('memory') ];

const leb = n => (n < 128 ? [ n ] : [ n % 128 + 128, ...leb(Math.floor(n / 128)) ]);
const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, ...leb(content.length), ...content ];
const vector = items => [ ...leb(items.length), ...items.flat() ];
const valueTypes = text => vector([ ...text ].map(type => [ VALUE_TYPES[type] ]));

// Takes the types by name, with i for i32, I for i64 and e for externref:
// { fd_close: 'i:i', proc_exit: 'i:' }
//
// (module
//   (import "wasi_snapshot_preview1" "<name>" (func $<name> <type>))   ;; for each name
//   (memory (export "memory") 1)
//   (func (export "<name>") <type> (call $<name> (local.get 0) ...)))  ;; for each name
export function newForwarding(types) {
    const functions = Object.entries(types).map(([ name, type ]) => [ name, ...type.split(':') ]);
    const n = functions.length;

    return new WebAssembly.Module(new Uint8Array([ 0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, vector(functions.map(([ , params, results ]) =>
            [ 96, ...valueTypes(params), ...valueTypes(results) ]))),
        ...section(2, vector(functions.map(([ name ], i) =>
            [ ...string('wasi_snapshot_preview1'), ...string(name), 0, i ]))),
        ...section(3, vector(functions.map((_, i) => [ i ]))),
        ...section(5, [ 1, 0, 1 ]),
        ...section(7, vector([ [ ...MEMORY, 2, 0 ],
            ...functions.map(([ name ], i) => [ ...string(name), 0, n + i ]) ])),
        ...section(10, vector(functions.map(([ , params ], i) => {
            const body = [ 0, ...[ ...params ].flatMap((_, param) => [ 32, param ]), 16, i, 11 ];

            return [ body.length, ...body ];
        }))),
    ]));
}

// The functions of `wasiImport`, with a JS function around those with these names.
// `calls` gets the name of each call.
export function wrapFunctions(wasiImport, names = Object.keys(wasiImport), calls = []) {
    const wrapped = names.map(name => [ name, (...args) => {
        calls.push(name);

        return wasiImport[name](...args);
    } ]);

    return { ...wasiImport, ...Object.fromEntries(wrapped) };
}
