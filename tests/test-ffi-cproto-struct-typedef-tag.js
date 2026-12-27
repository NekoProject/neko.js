import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A struct that is defined where it is used is known by its own name as well.
const { symbols, types, close } = FFI.dlopenCProto(sopath, `
    typedef struct limits { uint32_t min_size; uint32_t max_size; } limits_t;
    struct outer { char tag; struct inner { int x; } a; struct { short int y; } b; };
    int device_desc_span(struct device_desc *d);
    struct device_desc { uint32_t id; struct limits *limits; };
`);
const { Pointer } = FFI;

assert.is(types.get('limits_t'), types.get('struct limits'));
assert.eq(types.get('struct inner').size, 4);
assert.eq(types.get('struct outer').ffiType.offsets, [ 0, 4, 8 ]);
assert.notOk([ ...types.keys() ].some(name => name.includes('unnamed')));

const limits = Pointer.createRef(types.get('limits_t'), { min_size: 16, max_size: 1024 });
const desc = Pointer.createRef(types.get('struct device_desc'), { id: 7, limits });

assert.eq(symbols.device_desc_span(desc), 1008);

close();
