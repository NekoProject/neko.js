import assert from 'neko:assert';

if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

// Looking up a key takes about the same time whatever kind of value it is. These differ by a factor of
// hundreds to thousands if the hashes of similar keys are similar, so the limit can be generous.
const COUNT = 10000;
const LIMIT = 25;

const kinds = {
    'integers': i => i,
    'fractions': i => i + 0.5,
    'timestamps': i => 1.79e12 + i,
    'packed pairs': i => (i >> 7) * 2 ** 32 + (i & 127),
    'BigInts': i => BigInt(i),
};

function measure(makeKey) {
    const keys = Array.from({ length: COUNT }, (_, i) => makeKey(i));
    let best = Infinity;

    for (let round = 0; round < 3; round++) {
        const start = performance.now();
        const map = new Map();

        for (const key of keys) {
            map.set(key, key);
        }

        for (const key of keys) {
            map.get(key);
        }

        best = Math.min(best, performance.now() - start);
    }

    return best;
}

const strings = measure(i => `key${i}`);

for (const [ name, makeKey ] of Object.entries(kinds)) {
    const time = measure(makeKey);

    assert.ok(time < strings * LIMIT, `${name}: ${time} ms, strings: ${strings} ms`);
}
