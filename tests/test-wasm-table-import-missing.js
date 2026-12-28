// A module that imports a table can't be instantiated without one, whatever the name of the
// import. WAMR used to create a table itself for some module names (NJS-89).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, LinkError, Module, Table } = WebAssembly;

// (module (import NAME "t" (table 1 funcref))
//         (func (export "size") (result i32) (table.size 0)))
const newModule = name => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 8 + name.length, 1, name.length, ...new TextEncoder().encode(name), 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 7, 1, 5, 0, 252, 16, 0, 11,
]));
const newTable = () => new Table({ element: 'anyfunc', initial: 1 });

for (const name of [ 'env', '', 'js', 'wasi_unstable', 'wasi_snapshot_preview1' ]) {
    const module = newModule(name);

    assert.throws(() => new Instance(module), LinkError, `"${name}": no import object`);
    assert.throws(() => new Instance(module, {}), LinkError, `"${name}": no namespace`);
    assert.throws(() => new Instance(module, { [name]: {} }), LinkError, `"${name}": no table`);
    assert.eq(new Instance(module, { [name]: { t: newTable() } }).exports.size(), 1, `"${name}": a table`);
}

{
    const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
    const module = newModule('wasi_snapshot_preview1');

    assert.throws(() => new Instance(module, wasi.getImportObject()), LinkError, 'the namespace of neko:wasi');
}

const module = newModule('env');
const { size } = new Instance(module, { env: { t: newTable() } }).exports;

for (const t of [ null, 1, 'x', {}, [], size, new WebAssembly.Memory({ initial: 1 }), Table ]) {
    assert.throws(() => new Instance(module, { env: { t } }), LinkError, 'another value');
}

// What makes an object a Table is not its prototype.
{
    const t = newTable();

    assert.throws(() => new Instance(module, { env: { t: Object.create(Table.prototype) } }), LinkError);
    assert.throws(() => new Instance(module, { env: { t: new Proxy(t, {}) } }), LinkError);
    Object.setPrototypeOf(t, null);
    assert.eq(new Instance(module, { env: { t } }).exports.size(), 1);
}
