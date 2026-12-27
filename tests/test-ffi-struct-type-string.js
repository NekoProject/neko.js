import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A `char *` in a struct from a C header converts like any other: from a string, which
// stays alive for as long as the struct does, and back.
const { ArrayType, Pointer, StructType, defineStruct, types } = FFI;
const { symbols, types: declared, close } = FFI.dlopenCProto(sopath, `
    struct str_test { char *s; int n; };
    struct names { char *list[3]; int count; };

    char *sprint_str_test(struct str_test *t);
    char *sprint_str_byval_test(struct str_test t);
    struct str_test return_str_test(int n);
    char *join_names(struct names *n);
`);
const strTest = declared.get('struct str_test');
const names = declared.get('struct names');

// Reuses the memory of everything that was freed.
function churn() {
    neko.engine.gc.run();

    const garbage = [];

    for (let i = 0; i < 2000; i++) {
        garbage.push(new Uint8Array(8 + i % 64).fill(0x21));
    }

    return garbage.length;
}

// By reference.
const ref = Pointer.createRef(strTest, { s: [ 'te', 'xt' ].join(''), n: 1 });
const list = [ 'one', null, 'th' + 'ree' ];
const namesRef = Pointer.createRef(names, { list, count: 3 });

churn();
assert.eq(symbols.sprint_str_test(ref), 'text:1');
assert.eq(ref.deref(), { s: 'text', n: 1 });
assert.eq(symbols.join_names(namesRef), 'one;(null);three;');
assert.eq(namesRef.deref(), { list, count: 3 });

// By value, in both directions.
assert.eq(symbols.sprint_str_byval_test({ s: 'by value', n: 2 }), 'by value:2');
assert.eq(symbols.return_str_test(3), { s: 'static text', n: 3 });
assert.eq(symbols.return_str_test(0), { s: null, n: 0 });

// Without a value, it is a null pointer.
for (const value of [ { s: null, n: 1 }, { s: undefined, n: 1 }, { n: 1 } ]) {
    assert.eq(symbols.sprint_str_test(Pointer.createRef(strTest, value)), '(null):1');
    assert.eq(strTest.fromBuffer(strTest.toBuffer(value)), { s: null, n: 1 });
}

close();

// A string keeps its place through arrays of structs, nested structs and defineStruct().
const pair = new ArrayType(strTest, 2, 'str_test[2]');
const outer = new StructType([ [ 'id', types.uint8 ], [ 'pair', pair ] ], 'outer');
const defined = defineStruct([
    [ 'id', 'u8' ],
    [ 'outers', new ArrayType(outer, 1, 'outer[1]') ],
    [ 'names', new ArrayType(types.string, 2, 'char*[2]') ],
]);
const make = key => ({
    id: key,
    outers: [ { id: key, pair: [ { s: `first ${key}`, n: 1 }, { s: `second ${key}`, n: 2 } ] } ],
    names: [ `third ${key}`, null ],
});
const bytes = new Uint8Array(defined.size * 2);

defined.packListInto([ make(1), make(2) ], bytes);
defined.packListInto([ make(3) ], bytes);
churn();
assert.eq(defined.unpackList(bytes, 2), [ make(3), make(2) ]);
