import assert from 'neko:assert';

import ca from './fixtures/ca.pem' with { type: 'text' };
import { tryRequest } from './helpers/h3-try-request.js';


assert.eq(await tryRequest({ ca, requestCert: true }, {}), 'refused');
