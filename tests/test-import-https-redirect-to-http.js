import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createModuleServer } from './helpers/http-modules.js';
import { runProgram } from './helpers/run-program.js';

// What is imported over HTTPS can't be replaced on the way. A redirect to HTTP would give
// that up, so the import fails, without a request to the other server.

const plain = await createModuleServer(() => '"plain"');
const locations = {
    '/plain': `${plain.url}mod`,
    '/again': '/plain',
    '/secure': '/mod',
};
const secure = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: request => {
        const location = locations[new URL(request.url).pathname];

        return location ? new Response(null, { status: 302, headers: { location } }) : new Response('"secure"');
    },
});

const env = { NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem') };

async function importAs(type, pathname) {
    const url = `https://127.0.0.1:${secure.port}${pathname}`;
    const options = type ? `, { with: { type: '${type}' } }` : '';
    const code = `import('${url}'${options}).then(m => m.default, String).then(v => console.log(String(v)))`;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ], { env });

    return stdout || stderr;
}

try {
    assert.eq(await importAs('text', '/secure'), '"secure"', 'a redirect to HTTPS is followed');

    const cases = [ undefined, 'json', 'text', 'bytes' ].map(type => [ type, '/plain' ]);

    await Promise.all([ ...cases, [ 'text', '/again' ] ].map(async ([ type, pathname ]) => {
        const result = await importAs(type, pathname);

        assert.ok(result.startsWith('ReferenceError: could not load'), `${type} ${pathname}: ${result}`);
        assert.ok(result.includes('redirected to http:'), `${type} ${pathname} says why: ${result}`);
    }));

    assert.eq(plain.requests(), 0, 'requests over HTTP');
} finally {
    plain.close();
    await secure.close();
}
