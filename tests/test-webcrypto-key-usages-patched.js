import assert from 'neko:assert';

// A program that replaces the built-ins for arrays must not get the usages inside a key, nor
// decide what the key can be used for.

const { apply } = Reflect;
const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const hmac = { name: 'HMAC', hash: 'SHA-256' };
const key = await subtle.importKey('raw', data, hmac, true, [ 'sign' ]);
const originals = new Map(Reflect.ownKeys(Array.prototype)
    .filter(name => name !== 'constructor' && typeof Array.prototype[name] === 'function')
    .map(name => [ name, Array.prototype[name] ]));
const { includes } = Array.prototype;
const lists = [];
let calls = 0;
let signature, jwk, verified;

originals.forEach((original, name) => {
    Array.prototype[name] = function(...args) {
        lists[calls++] = this;

        return apply(original, this, args);
    };
});

try {
    [].includes();
    signature = await subtle.sign('HMAC', key, data);
    jwk = await subtle.exportKey('jwk', key);
} finally {
    originals.forEach((original, name) => {
        Array.prototype[name] = original;
    });
}

assert.ok(calls > 0, 'the built-ins were replaced');
assert.eq(signature.byteLength, 32);
assert.eq(jwk.key_ops, [ 'sign' ]);

for (const list of [ jwk.key_ops, ...lists ]) {
    if (Array.isArray(list) && !Object.isFrozen(list)) {
        list.push('verify');
    }
}

const verify = () => subtle.verify('HMAC', key, signature, data).then(() => null, e => e.name);

assert.eq(await verify(), 'InvalidAccessError');
assert.eq((await subtle.exportKey('jwk', key)).key_ops, [ 'sign' ]);

Array.prototype.includes = () => true;

try {
    verified = verify();
} finally {
    Array.prototype.includes = includes;
}

assert.eq(await verified, 'InvalidAccessError');
