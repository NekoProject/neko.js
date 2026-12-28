// Has C call JSCallbacks from a thread of its own, and prints what came of it as JSON.
import { FFI, sopath } from './ffi.js';

const { JSCallback, types } = FFI;
const { symbols } = FFI.dlopen(sopath, {
    start_thread: { args: [ types.jscallback(), 'int' ], returns: 'int' },
    stop_thread: { args: [ 'int' ], returns: 'int' },
    thread_calls: { returns: 'int' },
    call_callback: { args: [ types.jscallback(), 'int' ], returns: 'int' },
});
let ran = 0;
const callback = new JSCallback(types.sint, [ types.sint ], n => {
    ran++;

    return n + 1;
});
const nothing = new JSCallback(types.void, [ types.sint ], () => {
    ran++;
});
const result = {};

// The calls are over before anything else happens.
symbols.start_thread(callback, 1000);
result.total = symbols.stop_thread(0);
symbols.start_thread(nothing, 1);
symbols.stop_thread(0);

// The calls go on while this thread is busy with JS. An endless series of them, so
// that they overlap whatever the machine does.
symbols.start_thread(callback, 0);

const objects = [];
const end = performance.now() + 200;

while (performance.now() < end || symbols.thread_calls() < 1000) {
    objects.push({ text: `object ${objects.length}`, list: [ objects.length ] });

    if (objects.length > 5000) {
        objects.length = 0;
        neko.engine.gc.run();
    }
}

result.busyTotal = symbols.stop_thread(1);
result.intact = objects.every(({ text, list }, i) => text === `object ${i}` && list[0] === i);
result.ran = ran;

// The callback still works on its own thread.
result.own = symbols.call_callback(callback, 41);

console.log(JSON.stringify(result));
