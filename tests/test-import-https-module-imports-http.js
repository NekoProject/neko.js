import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { createModuleServer } from './helpers/http-modules.js';
import { runProgram } from './helpers/run-program.js';

// As in Deno, a module that came over HTTPS can't import one over HTTP. It can import
// others over HTTPS, and a module that came over HTTP can import from both.

let secureUrl;

const plain = await createModuleServer(target =>
    target === '/from-http' ? `export { default } from '${secureUrl}mod';` : 'export default "plain";');
const modules = {
    '/static': `export { default } from '${plain.url}mod';`,
    '/dynamic': `export default await import('${plain.url}mod').then(m => m.default, String);`,
    '/mapped': 'export { default } from "mapped";',
    '/relative': 'export { default } from "./mod";',
    '/mod': 'export default "secure";',
};
const secure = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: request => new Response(modules[new URL(request.url).pathname]),
});

secureUrl = `https://127.0.0.1:${secure.port}/`;

const dir = await neko.makeTempDir('test_XXXXXX');
const map = path.join(dir, 'map.json');

await neko.writeFile(map, JSON.stringify({ imports: { mapped: `${plain.url}mod` } }));

await neko.writeFile(path.join(dir, 'main.js'),
    'import(neko.args.at(-1)).then(m => m.default, String).then(v => console.log(v));');

async function importUrl(url) {
    const { stdout, stderr } = await runProgram([
        neko.exePath, 'run', `--import-map=${map}`, path.join(dir, 'main.js'), url
    ], {
        env: { NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem') },
    });

    return stdout || stderr;
}

try {
    await Promise.all([ 'static', 'dynamic', 'mapped' ].map(async name => {
        const url = secureUrl + name;

        assert.eq(await importUrl(url),
            `ReferenceError: could not load '${plain.url}mod': the module that imports it, '${url}', was loaded over https:`,
            name);
    }));

    assert.eq(plain.requests(), 0, 'requests over HTTP');
    assert.eq(await importUrl(`${secureUrl}relative`), 'secure', 'HTTPS to HTTPS');
    assert.eq(await importUrl(`${plain.url}from-http`), 'secure', 'HTTP to HTTPS');
    assert.eq(await importUrl('mapped'), 'plain', 'the program itself, over HTTP');
} finally {
    plain.close();
    await secure.close();
    await neko.remove(dir);
}
