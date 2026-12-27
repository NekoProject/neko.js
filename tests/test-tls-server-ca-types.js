import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import otherCa from './fixtures/other-ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


// The client's certificate is signed by ca.pem.
const accepted = {
    'Uint8Array': new TextEncoder().encode(ca),
    'array': [ otherCa, new TextEncoder().encode(ca) ],
};

for (const [ name, value ] of Object.entries(accepted)) {
    assert.eq(await tryConnect({ ca: value, verifyPeer: true }, { cert, key }), 'accepted', name);
}
