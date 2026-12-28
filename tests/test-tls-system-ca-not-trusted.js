import assert from 'neko:assert';

import { caPath, fetchText, UNTRUSTED, withServer } from './helpers/system-ca.js';


// CAs that are in the system's store, but that the system doesn't trust for servers, or only for
// some names, which can't be checked here.
for (const name of [ 'denied', 'code-signing', 'intermediate', 'name-constraints' ]) {
    await withServer(name, async server => {
        const { status, stderr } = await fetchText(server);

        assert.eq(status.exit_status, 1, `${name} is not trusted`);
        assert.ok(stderr.includes(UNTRUSTED), `the issuer is the reason: ${stderr}`);

        const extra = await fetchText(server, { NODE_EXTRA_CA_CERTS: caPath(name) });

        assert.eq(extra.stdout, 'hello', `nothing else is wrong with the certificate: ${extra.stderr}`);
    });
}
