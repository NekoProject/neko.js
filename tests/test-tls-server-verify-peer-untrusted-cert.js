import assert from 'neko:assert';

import otherCa from './fixtures/other-ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


// The client's certificate is signed by ca.pem.
assert.eq(await tryConnect({ ca: otherCa, verifyPeer: true }, { cert, key }), 'rejected');
