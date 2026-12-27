import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// An array of arrays inside a struct, whose elements are the inner arrays.
const { symbols, types, close } = FFI.dlopenCProto(sopath, `
    typedef int row[3];
    struct table { char names[2][8]; int cells[2][3]; };
    struct rows { char names[2][8]; row cells[2]; };
    size_t sizeof_struct_table(void);
    int table_cell(struct table *t, int row, int column);
    const char *table_name(struct table *t, int row);
`);
const table = types.get('struct table');

assert.eq(table.size, symbols.sizeof_struct_table());
assert.eq(types.get('struct rows').size, table.size);
assert.eq(table.fields.map(([ , type ]) => type.name), [ 'type_schar[2][8]', 'type_sint[2][3]' ]);

const data = {
    names: [ [ ...'left' ], [ ...'right' ] ].map(name => name.map(c => c.charCodeAt(0))),
    cells: [ [ 1, 2, 3 ], [ 4, 5, 6 ] ],
};
const ref = FFI.Pointer.createRef(table, data);

assert.eq(symbols.table_cell(ref, 0, 2), 3);
assert.eq(symbols.table_cell(ref, 1, 0), 4);
assert.eq(symbols.table_name(ref, 1), 'right');
assert.eq(ref.deref().cells, data.cells);

close();

// The same type built by hand.
const names = new FFI.ArrayType(new FFI.StaticStringType(8, 'char[8]'), 2, 'char[2][8]');

assert.eq(names.size, 16);
assert.eq(names.fromBuffer(names.toBuffer([ 'left', 'right' ])), [ 'left', 'right' ]);
