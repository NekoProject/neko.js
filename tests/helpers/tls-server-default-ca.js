import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };
import { tryConnect } from './tls-try-connect.js';


console.log(await tryConnect({ verifyPeer: true }, { cert, key }));
