import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


// As in Node, `ca` alone does not make the server ask for a certificate.
assert.eq(await tryConnect({ ca }, {}), 'accepted');
