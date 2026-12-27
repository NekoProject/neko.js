import assert from 'neko:assert';

// HKDF and PBKDF2 have no length of their own, so there is no default. For HKDF, null used to end the
// program.

const { subtle } = crypto;
const bytes = new Uint8Array(16);

for (const name of [ 'HKDF', 'PBKDF2' ]) {
    const params = { name, hash: 'SHA-256', salt: bytes, info: bytes, iterations: 1 };
    const key = await subtle.importKey('raw', bytes, name, false, [ 'deriveBits' ]);

    for (const length of [ [ null ], [ undefined ], [] ]) {
        const error = await subtle.deriveBits(params, key, ...length).then(() => null, e => e);

        assert.eq(error?.name, 'OperationError', `${name}: [${length}]`);
    }
}
