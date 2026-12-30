import assert from 'neko:assert';

// Streams can still be transferred if the program has replaced what they are made with.

const patched = [];

function patch(object, name, descriptor) {
    patched.push([ object, name, Object.getOwnPropertyDescriptor(object, name) ]);
    Reflect.defineProperty(object, name, { configurable: true, ...descriptor });
}

function userCode() {
    throw new Error('user code');
}

const { getReader } = ReadableStream.prototype;
const { getWriter } = WritableStream.prototype;
const written = Promise.withResolvers();
const source = ReadableStream.from([ 'a' ]);
const sink = new WritableStream({ write: written.resolve });
const pair = new TransformStream();
const list = [ source, sink, pair ];

let copies;
let read;

for (const { prototype } of [ ReadableStream, WritableStream, TransformStream ]) {
    for (const name of Object.getOwnPropertyNames(prototype)) {
        if (name !== 'constructor' && !name.startsWith('_')) {
            patch(prototype, name, { get: userCode, set: userCode });
        }
    }
}

for (const name of [ 'ReadableStream', 'WritableStream', 'TransformStream', 'MessagePort', 'MessageChannel' ]) {
    patch(globalThis, name, { value: undefined });
}

patch(Reflect, 'apply', { value: null });
patch(Promise.prototype, 'catch', { value: null });
patch(Object, 'defineProperty', { value: null });

try {
    copies = structuredClone(list, { transfer: list });
    read = await getReader.call(copies[0]).read();
    await getWriter.call(copies[1]).write('b');
    await written.promise;
} finally {
    // Also needed to create events.
    while (patched.length > 0) {
        Reflect.defineProperty(...patched.pop());
    }
}

assert.deepEqual(read, { value: 'a', done: false });
assert.eq(await written.promise, 'b');
assert.ok(copies[2] instanceof TransformStream);
assert.ok(pair.readable.locked && pair.writable.locked);
