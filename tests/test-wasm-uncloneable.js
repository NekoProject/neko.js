import { WASI } from 'neko:wasi';

import { assertUncloneable } from './helpers/uncloneable.js';

const module = new WebAssembly.Module(new Uint8Array([ 0, 97, 115, 109, 1, 0, 0, 0 ]));

assertUncloneable(new WebAssembly.Instance(module), 'Instance');
assertUncloneable(new WebAssembly.Memory({ initial: 1 }), 'Memory');
assertUncloneable(new WebAssembly.Global({ value: 'i32' }, 1), 'Global');
assertUncloneable(new WebAssembly.Table({ element: 'externref', initial: 1 }), 'Table');
assertUncloneable(new WASI({ version: 'wasi_snapshot_preview1' }), 'WASI');
