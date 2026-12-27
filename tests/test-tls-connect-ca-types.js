import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import otherCa from './fixtures/other-ca.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


// The server's certificate is signed by ca.pem.
const bytes = new TextEncoder().encode(ca);
const accepted = {
    'Uint8Array': bytes,
    'DataView': new DataView(bytes.slice().buffer),
    'array of strings': [ otherCa, ca ],
    'array of Uint8Arrays': [ new TextEncoder().encode(otherCa), bytes ],
    'array without trailing newlines': [ otherCa.trimEnd(), ca.trimEnd() ],
};

for (const [ name, value ] of Object.entries(accepted)) {
    assert.eq(await tryConnect({}, { ca: value }), 'accepted', name);
}
