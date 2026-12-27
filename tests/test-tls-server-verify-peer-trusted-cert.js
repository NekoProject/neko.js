import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './helpers/tls-try-connect.js';


assert.eq(await tryConnect({ ca, verifyPeer: true }, { cert, key }), 'accepted');
