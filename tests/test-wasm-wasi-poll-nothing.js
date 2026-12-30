// poll_oneoff() without subscriptions returns EINVAL, as in Node. It never returned (NJS-543).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "poll_oneoff" (func $poll (param i32 i32 i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "poll_oneoff" (func $poll)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 1, 96, 4, 127, 127, 127, 127, 1, 127,
    2, 38, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 112, 111, 108, 108, 95, 111, 110, 101, 111, 102, 102, 0, 0,
    5, 3, 1, 0, 1,
    7, 24, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 11, 112, 111, 108, 108, 95, 111, 110, 101, 111, 102,
    102, 0, 0,
]));

const EINVAL = 28;
const SUBSCRIPTIONS_ADDRESS = 1024;
const EVENTS_ADDRESS = 2048;
const COUNT_ADDRESS = 4096;
const UNTOUCHED = 0xaaaaaaaa;

const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
const instance = new WebAssembly.Instance(module, wasi.getImportObject());
const { poll_oneoff, memory } = instance.exports;
const view = new DataView(memory.buffer);

view.setUint32(COUNT_ADDRESS, UNTOUCHED, true);

assert.eq(poll_oneoff(SUBSCRIPTIONS_ADDRESS, EVENTS_ADDRESS, 0, COUNT_ADDRESS), EINVAL, 'poll_oneoff()');
assert.eq(view.getUint32(COUNT_ADDRESS, true), UNTOUCHED, 'the number of events is not written');
