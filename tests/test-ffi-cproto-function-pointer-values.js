import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A struct can hold a pointer to a function, be it a C function or a JSCallback. What
// comes out of a struct or a call is an address.
const { JSCallback, Pointer, types } = FFI;

for (const header of [
    `struct operation { int (*apply)(int); int operand; };
     int (*get_times_two(void))(int);
     int run_operation(struct operation *op);`,
    `typedef int (*function)(int);
     struct operation { function apply; int operand; };
     function get_times_two(void);
     int run_operation(struct operation *op);`,
]) {
    const { symbols, types: declared, close } = FFI.dlopenCProto(sopath, header);
    const operation = declared.get('struct operation');
    const run = fields => symbols.run_operation(Pointer.createRef(operation, fields));
    const triple = new JSCallback(types.sint, [ types.sint ], n => n * 3);

    assert.eq(run({ apply: symbols.get_times_two(), operand: 21 }), 42);
    assert.eq(run({ apply: triple, operand: 14 }), 42);
    assert.eq(run({ apply: triple.addr, operand: 14 }), 42);
    assert.eq(run({ apply: null, operand: 1 }), -1);

    // Anything else would end up as NULL, for C to call.
    for (const apply of [ n => n * 3, {}, 1, undefined ]) {
        assert.throws(() => run({ apply, operand: 1 }), /a function pointer takes a JSCallback/);
    }

    const { apply } = Pointer.createRef(operation, { apply: triple, operand: 1 }).deref();

    assert.ok(apply.equals(triple.addr));
    assert.eq(Pointer.createRef(operation, { apply: null, operand: 1 }).deref(), { apply: null, operand: 1 });
    close();
}

// The same in an array.
const { types: declared, close } = FFI.dlopenCProto(sopath, 'struct table { void (*handlers[3])(int); };');
const table = declared.get('struct table');
const handler = new JSCallback(types.void, [ types.sint ], () => {});
const { handlers } = table.fromBuffer(table.toBuffer({ handlers: [ handler, null, handler.addr ] }));

assert.eq(handlers.map(address => address?.equals(handler.addr)), [ true, undefined, true ]);

close();
