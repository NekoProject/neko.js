import { FFI, sopath } from './helpers/ffi.js';
import { assertUncloneable } from './helpers/uncloneable.js';

const { types } = FFI;
const callback = new FFI.JSCallback(types.sint, [], () => 1);

assertUncloneable(callback, 'JSCallback');
assertUncloneable(FFI.Pointer.createRef(types.sint, 1), 'Pointer');
assertUncloneable(new FFI.PointerType(types.sint, 1), 'PointerType');
assertUncloneable(new FFI.StructType([ [ 'a', types.sint ] ], 'a'), 'StructType');
assertUncloneable(new FFI.ArrayType(types.sint, 2, 'a'), 'ArrayType');
assertUncloneable(new FFI.StaticStringType(4, 'a'), 'StaticStringType');
assertUncloneable(FFI.defineStruct([ [ 'a', 'i32' ] ]), 'StructDef');
assertUncloneable(FFI.defineEnum({ A: 1 }), 'EnumDef');

const header = 'struct missing; struct known { int a; }; int simple_func1(int);';
const { types: declared, close } = FFI.dlopenCProto(sopath, header);

assertUncloneable(declared.get('struct missing'), 'IncompleteStruct');
assertUncloneable(declared.get('struct known'), 'StructType');
close();
