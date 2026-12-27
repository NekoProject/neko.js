import assert from 'neko:assert';

// One iv, bumped for each message without waiting for the one before: each message is encrypted with
// the iv as it was at the call. With the same iv twice, AES-GCM and AES-CTR are broken.

const { subtle } = crypto;
const data = new Uint8Array(32);

for (const [ name, param, size, extra ] of [
    [ 'AES-GCM', 'iv', 12, {} ],
    [ 'AES-CBC', 'iv', 16, {} ],
    [ 'AES-CTR', 'counter', 16, { length: 32 } ],
]) {
    const key = await subtle.generateKey({ name, length: 256 }, false, [ 'encrypt', 'decrypt' ]);
    const iv = new Uint8Array(size);
    const jobs = [];

    for (let i = 0; i < 3; i++) {
        jobs.push(subtle.encrypt({ name, [param]: iv, ...extra }, key, data));
        iv[0]++;
    }

    assert.eq(iv[0], 3, `${name}: the iv can be written to meanwhile`);

    for (const [ i, ciphertext ] of (await Promise.all(jobs)).entries()) {
        const used = new Uint8Array(size);

        used[0] = i;

        const alone = await subtle.encrypt({ name, [param]: used, ...extra }, key, data);

        assert.eq(new Uint8Array(ciphertext), new Uint8Array(alone), `${name}: message ${i} has its own iv`);
    }
}
