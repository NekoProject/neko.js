import assert from 'neko:assert';

// Copying and receiving a Blob or File must not run more code of a program than another
// message does: QuickJS is in the middle of walking the message then.

const { defineProperty, getOwnPropertyDescriptor, getPrototypeOf, setPrototypeOf } = Object;
const { apply } = Reflect;
const typedArray = getPrototypeOf(Uint8Array.prototype);
const undo = [];
let counting = false;
let calls = '';

function called(name) {
    if (counting) {
        calls += ` ${name}`;
    }
}

/** Replace a property with an accessor that does the same, but is counted. */
function patch(object, key) {
    const old = getOwnPropertyDescriptor(object, key);
    const name = String(key);

    undo.unshift(() => old ? defineProperty(object, key, old) : delete object[key]);
    defineProperty(object, key, {
        __proto__: null,
        configurable: true,
        get() {
            called(name);

            return old?.get ? apply(old.get, this, []) : old?.value;
        },
        set(value) {
            called(`set ${name}`);
            defineProperty(this, key, { __proto__: null, value, configurable: true, enumerable: true, writable: true });
        },
    });
}

class Parent {
    constructor() {
        called('Parent');
    }
}

const targets = [
    ...[ 'constructor', 'buffer', 'byteLength', 'byteOffset', 'length', 'set', 'slice', 'subarray' ].map(key => [ typedArray, key ]),
    [ Uint8Array.prototype, 'constructor' ],
    [ getPrototypeOf(Uint8Array), Symbol.species ],
    ...[ 'constructor', 'byteLength', 'slice' ].map(key => [ ArrayBuffer.prototype, key ]),
    [ ArrayBuffer, Symbol.species ],
    [ ArrayBuffer, 'isView' ],
    ...[ 0, 'push', Symbol.iterator, 'constructor' ].map(key => [ Array.prototype, key ]),
    ...[ 'parts', 'size', 'endings', 'file', 'name', 'lastModified', 'read', 'write' ].map(key => [ Object.prototype, key ]),
    ...[ 'size', 'type', 'stream', 'slice' ].map(key => [ Blob.prototype, key ]),
    ...[ 'name', 'lastModified' ].map(key => [ File.prototype, key ]),
    ...[ 'apply', 'construct' ].map(key => [ Reflect, key ]),
    ...[ 'Blob', 'File', 'Uint8Array', 'ArrayBuffer', 'TextEncoder', 'Reflect' ].map(key => [ globalThis, key ]),
];
const OriginalFile = File;
const OriginalBlob = Blob;
const { port1, port2 } = new MessageChannel();
const plain = { a: 1, b: 2, c: 3 };
const makeMessage = () => ({
    a: new Blob([ 'abc', 'def' ]).slice(1, 5),
    b: new File([ 'xyz' ], 'a').slice(1),
    c: new File([ 'xyz' ], 'a'),
});
const messages = [ plain, makeMessage(), plain, makeMessage() ];
// Filled in place: adding an element would call the setter above.
const results = [ null, null, null, null ];
const counts = [ '', '', '', '' ];
let current = 0;
let resolve;

port2.onmessage = event => {
    results[current] = event.data;
    resolve();
};

async function run(index, send) {
    const { promise, resolve: done } = Promise.withResolvers();

    current = index;
    resolve = done;
    calls = '';
    counting = true;
    send(messages[index]);
    await promise;
    counting = false;
    counts[index] = calls;
}

function clone(message) {
    results[current] = structuredClone(message);
    resolve();
}

const post = message => port1.postMessage(message);

for (let i = 0; i < targets.length; i++) {
    patch(targets[i][0], targets[i][1]);
}

setPrototypeOf(OriginalFile, Parent);

try {
    await run(0, clone);
    await run(1, clone);
    await run(2, post);
    await run(3, post);
} finally {
    counting = false;
    setPrototypeOf(OriginalFile, OriginalBlob);
    undo.forEach(restore => restore());
}

assert.eq(counts[1], counts[0], 'structuredClone()');
assert.eq(counts[3], counts[2], 'postMessage()');

for (const { a, b, c } of [ results[1], results[3] ]) {
    assert.eq(await a.text(), 'bcde');
    assert.eq(await b.text(), 'yz');
    assert.ok(c instanceof File);
    assert.eq(c.name, 'a');
    assert.eq(await c.text(), 'xyz');
}

port1.close();
port2.close();
