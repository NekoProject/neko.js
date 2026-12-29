import { checkPairs } from './helpers/cryptokey-copy.js';

// Small keys, because larger ones take long to generate on a sanitizer build.
const rsa = { modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };

await checkPairs({ ...rsa, name: 'RSASSA-PKCS1-v1_5' }, [ 'sign', 'verify' ]);
await checkPairs({ ...rsa, name: 'RSA-PSS', hash: 'SHA-384' }, [ 'sign', 'verify' ], { saltLength: 32 });
await checkPairs({ ...rsa, name: 'RSA-OAEP' }, [ 'encrypt', 'decrypt' ]);
