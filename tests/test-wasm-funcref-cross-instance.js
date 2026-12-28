// A function of one instance can be stored in the global or in the table of another one, which
// then calls it. WAMR has no references that mean the same in all instances: this used to be
// refused, so that it didn't silently call a wrong function (NJS-89).

import assert from 'tjs:assert';
import globalData from './wasm/funcref-global.wasm' with { type: 'bytes' };
import tableData from './wasm/table.wasm' with { type: 'bytes' };

// --- funcref globals ---
{
    const { instance: a } = await WebAssembly.instantiate(globalData);
    const { instance: b } = await WebAssembly.instantiate(globalData);

    a.exports.g_func.value = b.exports.ret7;
    assert.is(a.exports.g_func.value, b.exports.ret7, 'a cross-instance funcref global reads back as the same function');
    assert.eq(a.exports.g_func.value(), 7, 'and can be called');
    assert.isNot(a.exports.g_func.value, a.exports.ret7);

    a.exports.g_func.value = a.exports.ret7;
    assert.is(a.exports.g_func.value, a.exports.ret7);
    assert.eq(a.exports.g_func.value(), 7, 'same-instance funcref global set works');
}

// --- funcref tables ---
{
    const { instance: a } = await WebAssembly.instantiate(tableData);
    const { instance: b } = await WebAssembly.instantiate(tableData);

    a.exports.tbl.set(3, b.exports.add);
    assert.is(a.exports.tbl.get(3), b.exports.add, 'a cross-instance funcref in a table reads back as the same function');
    assert.eq(a.exports.call_indirect(3, 100, 200), 300, 'and the module can call it');

    a.exports.tbl.set(3, a.exports.add);
    assert.is(a.exports.tbl.get(3), a.exports.add);
    assert.eq(a.exports.call_indirect(3, 100, 200), 300, 'same-instance table.set works');
}
