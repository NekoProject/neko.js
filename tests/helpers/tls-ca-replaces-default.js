import otherCa from '../fixtures/other-ca.pem' with { type: 'text' };
import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './tls-try-connect.js';


const bytes = new TextEncoder().encode(otherCa);
const forms = {
    'string': otherCa,
    'Uint8Array': bytes,
    'array of strings': [ otherCa ],
    'array of Uint8Arrays': [ bytes ],
    'empty string': '',
    'empty Uint8Array': new Uint8Array(0),
    'empty array': [],
};
const results = {
    'not set': [ await tryConnect({}, { ca: undefined }), await tryConnect({ verifyPeer: true }, { cert, key }) ],
};

for (const [ name, ca ] of Object.entries(forms)) {
    results[name] = [ await tryConnect({}, { ca }), await tryConnect({ ca, verifyPeer: true }, { cert, key }) ];
}

console.log(JSON.stringify(results));
