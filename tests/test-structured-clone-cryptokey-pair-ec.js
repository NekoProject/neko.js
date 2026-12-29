import { checkPairs } from './helpers/cryptokey-copy.js';

await checkPairs({ name: 'ECDSA', namedCurve: 'P-256' }, [ 'sign', 'verify' ], { hash: 'SHA-256' });
await checkPairs({ name: 'Ed25519' }, [ 'sign', 'verify' ]);
await checkPairs({ name: 'ECDH', namedCurve: 'P-521' }, [ 'deriveBits' ]);
await checkPairs({ name: 'X25519' }, [ 'deriveBits' ]);
