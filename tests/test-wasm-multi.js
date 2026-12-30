import assert from 'tjs:assert';
import data from './wasm/multi.wasm' with { type: 'bytes' };


const { instance } = await WebAssembly.instantiate(data);
const { exports } = instance;

const v = exports.round_trip_many(1n, 5n, 42n);
assert.ok(Array.isArray(v), 'return value is an array');
assert.eq(v[0], 1n, '1st arg matches');
assert.eq(v[1], 5n, '2nd arg matches');
assert.eq(v[2], 42n, '3rd arg matches');
