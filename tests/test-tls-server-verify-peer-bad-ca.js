import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


// As in Node, a `ca` without a usable certificate trusts nobody.
for (const ca of [ '', 'not a certificate' ]) {
    assert.eq(await tryConnect({ ca, verifyPeer: true }, { cert, key }), 'rejected', JSON.stringify(ca));
}
