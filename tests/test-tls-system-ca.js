import assert from 'neko:assert';

import { fetchText, withServer } from './helpers/system-ca.js';


// CAs that a user or an administrator installed in the system are trusted without any settings.
const names = [ 'trusted', 'self-signed' ];

// Only macOS can trust an intermediate certificate as if it were a root.
if (navigator.userAgentData.platform === 'macOS') {
    names.push('trust-as-root');
}

for (const name of names) {
    await withServer(name, async server => {
        const { stdout, stderr } = await fetchText(server);

        assert.eq(stdout, 'hello', `${name} is trusted: ${stderr}`);
        assert.eq(stderr, '', 'no warnings');
    });
}
