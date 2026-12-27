import assert from 'neko:assert';

// Keys that are the same value are found however the engine stores them.
const f64 = new Float64Array(1);

function asDouble(value) {
    f64[0] = value;

    return f64[0];
}

const map = new Map();
const set = new Set();

for (let i = -500; i < 500; i++) {
    map.set(i, i);
    set.add(asDouble(i));
}

for (let i = -500; i < 500; i++) {
    assert.eq(map.get(asDouble(i)), i);
    assert.eq(map.get(i + 0.5 - 0.5), i);
    assert.ok(set.has(i));
    assert.ok(!map.has(i + 0.5));
    assert.ok(!map.has(BigInt(i)), 'a BigInt is not the number with the same value');
}

map.clear();
map.set(-0, 'zero');
map.set(NaN, 'nan');
assert.eq(map.get(0), 'zero');
assert.eq(map.get(asDouble(-0)), 'zero');
assert.ok(Object.is([ ...map.keys() ][0], 0));

const bits = new Uint32Array(f64.buffer);

for (const high of [ 0x7ff80000, 0xfff80000, 0x7ff00000, 0xffffffff ]) {
    bits.fill(1);
    bits[new Uint8Array(new Uint16Array([ 1 ]).buffer)[0]] = high;
    assert.ok(Number.isNaN(f64[0]));
    assert.eq(map.get(f64[0]), 'nan');
}

map.clear();

for (const power of [ 0n, 31n, 32n, 53n, 63n, 64n, 128n ]) {
    for (const difference of [ -1n, 0n, 1n ]) {
        map.set(2n ** power + difference, `${2n ** power + difference}`);
        map.set(-(2n ** power) + difference, `${-(2n ** power) + difference}`);
    }
}

for (const key of map.keys()) {
    assert.eq(map.get(BigInt(`${key}`)), `${key}`);
    assert.eq(map.get(key * 3n / 3n), `${key}`);
}
