import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// The bytes of a struct hold addresses, which the garbage collector doesn't see. What they
// point at stays alive with the struct, even if nothing else refers to it.
const { JSCallback, Pointer, StructType, types } = FFI;
const { symbols, types: declared, close } = FFI.dlopenCProto(sopath, `
    struct limits { uint32_t min_size; uint32_t max_size; };
    struct device_desc { uint32_t id; struct limits *limits; };
    struct operation { int (*apply)(int); int operand; };
    int device_desc_span(struct device_desc *d);
    int run_operation(struct operation *op);
    unsigned sum_byte_span(void *s);
`);

function churn() {
    neko.engine.gc.run();

    const garbage = [];

    for (let i = 0; i < 2000; i++) {
        garbage.push(new Uint8Array(8 + i % 64).fill(0x21));
    }

    return garbage.length;
}

const desc = Pointer.createRef(declared.get('struct device_desc'), {
    id: 1,
    limits: Pointer.createRef(declared.get('struct limits'), { min_size: 16, max_size: 1024 }),
});
const operation = Pointer.createRef(declared.get('struct operation'), {
    apply: new JSCallback(types.sint, [ types.sint ], n => n * 3),
    operand: 14,
});
const span = new StructType([ [ 'data', types.buffer ], [ 'length', types.size ] ], 'byte_span');
const spanBytes = span.toBuffer({ data: new Uint8Array([ 1, 2, 3 ]), length: 3 });

churn();
assert.eq(symbols.device_desc_span(desc), 1008);
assert.eq(symbols.run_operation(operation), 42);
assert.eq(symbols.sum_byte_span(spanBytes), 6);

close();
