import assert from 'neko:assert';

// Copying and receiving a key must not run more code of a program than another message does:
// QuickJS is in the middle of walking the message then, and the program could get the bytes of
// a key that is not extractable.

const { defineProperty, getOwnPropertyDescriptor, getPrototypeOf } = Object;
const { apply } = Reflect;
const { subtle } = crypto;
const typedArray = getPrototypeOf(Uint8Array.prototype);
const data = new Uint8Array([ 1, 2, 3 ]);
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

const targets = [
    ...[ 'constructor', 'buffer', 'byteLength', 'byteOffset', 'length', 'set', 'slice', 'subarray' ].map(key => [ typedArray, key ]),
    [ Uint8Array.prototype, 'constructor' ],
    [ getPrototypeOf(Uint8Array), Symbol.species ],
    ...[ 'constructor', 'byteLength', 'slice' ].map(key => [ ArrayBuffer.prototype, key ]),
    [ ArrayBuffer, Symbol.species ],
    ...[ 0, 'push', Symbol.iterator, 'constructor' ].map(key => [ Array.prototype, key ]),
    ...[ 'extractable', 'algorithm', 'usages', 'keyData', 'data', 'hash', 'name', 'length', 'publicExponent', 'read', 'write' ]
        .map(key => [ Object.prototype, key ]),
    ...[ 'type', 'extractable', 'algorithm', 'usages', 'constructor' ].map(key => [ CryptoKey.prototype, key ]),
    ...[ 'get', 'set', 'has' ].map(key => [ WeakMap.prototype, key ]),
    ...[ 'apply', 'construct' ].map(key => [ Reflect, key ]),
    [ Object, 'freeze' ],
    ...[ 'CryptoKey', 'Uint8Array', 'ArrayBuffer', 'WeakMap', 'Reflect', 'Object' ].map(key => [ globalThis, key ]),
];
const { port1, port2 } = new MessageChannel();
const plain = { a: 1, b: 2 };
const hmac = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign', 'verify' ]);
const { publicKey } = await subtle.generateKey(
    { name: 'RSA-PSS', modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' }, false,
    [ 'sign', 'verify' ]);
const message = { a: hmac, b: publicKey };
const messages = [ plain, message, plain, message ];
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

function clone(value) {
    results[current] = structuredClone(value);
    resolve();
}

const post = value => port1.postMessage(value);

for (let i = 0; i < targets.length; i++) {
    patch(targets[i][0], targets[i][1]);
}

try {
    await run(0, clone);
    await run(1, clone);
    await run(2, post);
    await run(3, post);
} finally {
    counting = false;
    undo.forEach(restore => restore());
}

assert.eq(counts[1], counts[0], 'structuredClone()');
assert.eq(counts[3], counts[2], 'postMessage()');

for (const { a, b } of [ results[1], results[3] ]) {
    assert.ok(await subtle.verify('HMAC', hmac, await subtle.sign('HMAC', a, data), data));
    assert.eq(b.algorithm, publicKey.algorithm);
    assert.eq(b.usages, [ 'verify' ]);
}

port1.close();
port2.close();
