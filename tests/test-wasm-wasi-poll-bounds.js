// poll_oneoff() returns EOVERFLOW if the subscriptions or events go beyond the end of the memory,
// as in Node. Only the first of each was checked, and the others could be anywhere in the process
// (NJS-596).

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

const ESUCCESS = 0;
const ENOSYS = 52;
const EOVERFLOW = 61;
const END = 65536;
const SUBSCRIPTION_SIZE = 48;
const EVENT_SIZE = 32;
const COUNT_SIZE = 4;

const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
const instance = new WebAssembly.Instance(module, wasi.getImportObject());
const { poll_oneoff, memory } = instance.exports;
const bytes = new Uint8Array(memory.buffer);

for (const [ label, subscriptions, events, n, count ] of [
    [ 'the second subscription is outside', END - SUBSCRIPTION_SIZE, 0, 2, 4096 ],
    [ 'the second event is outside', 0, END - EVENT_SIZE, 2, 4096 ],
    [ 'the only subscription crosses the end', END - SUBSCRIPTION_SIZE + 1, 0, 1, 4096 ],
    [ 'the only event crosses the end', 0, END - EVENT_SIZE + 1, 1, 4096 ],
    [ 'the number of events crosses the end', 0, 2048, 1, END - COUNT_SIZE + 1 ],
    [ 'the number of events crosses the end, no subscriptions', 0, 2048, 0, END - COUNT_SIZE + 1 ],
    [ 'the sizes are 0 in 32 bits', 0, 0, 2 ** 28, 4096 ],
    [ 'the largest number of subscriptions', 0, 0, -1, 4096 ],
    [ 'many subscriptions', END - SUBSCRIPTION_SIZE, END - EVENT_SIZE, 100000, 0 ],
]) {
    bytes.fill(0xaa);
    assert.eq(poll_oneoff(subscriptions, events, n, count), EOVERFLOW, label);
    assert.ok(bytes.every(byte => byte === 0xaa), `${label}: nothing is written`);
}

// All zeros is a clock that is due at once.
const expected = navigator.userAgentData.platform === 'Windows' ? ENOSYS : ESUCCESS;

for (const [ label, subscriptions, events, count ] of [
    [ 'subscriptions', END - 2 * SUBSCRIPTION_SIZE, 0, 4096 ],
    [ 'events', 0, END - 2 * EVENT_SIZE, 4096 ],
    [ 'the number of events', 0, 2048, END - COUNT_SIZE ],
]) {
    bytes.fill(0);
    assert.eq(poll_oneoff(subscriptions, events, 2, count), expected, `${label} up to the end of the memory`);
}
