// In a module that came over HTTP or HTTPS, a specifier that starts with / is a path on
// the same server, not a local file, and one that starts with // names another server.

import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';

function fetch(req) {
    const specifier = new URL(req.url).searchParams.get('import');

    return new Response(specifier ? `export { default } from '${specifier}';` : 'export default import.meta.url;');
}

async function importFrom(url, setup = '') {
    const code = `${setup}; import('${url}').then(m => m.default, String).then(v => console.log(v))`;
    const { stdout } = await runProgram([ neko.exePath, 'eval', code ], {
        env: { NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem') },
    });

    return stdout;
}

const listen = { port: 0, listenIp: '127.0.0.1', fetch };
const servers = [ neko.serve(listen), neko.serve({ ...listen, tls: { cert, key } }) ];

try {
    for (const [ i, scheme ] of [ 'http', 'https' ].entries()) {
        const origin = `${scheme}://127.0.0.1:${servers[i].port}`;

        for (const [ specifier, expected ] of [
            [ '/b.js', '/b.js' ],
            [ '/lib/../../b.js?v=1', '/b.js?v=1' ],
            [ `//127.0.0.1:${servers[i].port}/other.js`, '/other.js' ],
        ]) {
            assert.eq(await importFrom(`${origin}/dir/a.js?import=${encodeURIComponent(specifier)}`), origin + expected);
        }
    }

    // An import map comes first.
    const origin = `http://127.0.0.1:${servers[0].port}`;
    const map = `neko.setImportMap({ imports: { '/b.js': '${origin}/mapped.js' } })`;

    assert.eq(await importFrom(`${origin}/a.js?import=/b.js`, map), `${origin}/mapped.js`);
} finally {
    await Promise.all(servers.map(server => server.close()));
}
