import assert from 'neko:assert';
import path from 'neko:path';

import { fetchText, UNTRUSTED, withServer } from './helpers/system-ca.js';


// NODE_USE_SYSTEM_CA=0 and a CA bundle turn the system's CAs off.
const otherCaPath = path.join(import.meta.dirname, 'fixtures', 'other-ca.pem');
const missingPath = path.join(import.meta.dirname, 'fixtures', 'missing.pem');
const cases = [
    [ { NODE_USE_SYSTEM_CA: '0' }, 'fetch-text.js' ],
    [ { NODE_USE_SYSTEM_CA: '0' }, 'fetch-text-in-worker.js' ],
    [ { SSL_CERT_FILE: otherCaPath }, 'fetch-text.js' ],
];

await withServer('trusted', async server => {
    for (const [ env, helper ] of cases) {
        const { status, stderr } = await fetchText(server, env, helper);

        assert.eq(status.exit_status, 1, `not trusted by ${helper} with ${JSON.stringify(env)}`);
        assert.ok(stderr.includes(UNTRUSTED), `the issuer is the reason: ${stderr}`);
    }

    const { stdout, stderr } = await fetchText(server, { SSL_CERT_FILE: missingPath });

    assert.eq(stdout, 'hello', `trusted when the bundle can't be used: ${stderr}`);
    assert.ok(stderr.startsWith(`warning: ignoring CA bundle (${missingPath}): `), `reported: ${stderr}`);
});
