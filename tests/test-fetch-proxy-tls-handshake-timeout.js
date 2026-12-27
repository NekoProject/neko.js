// Behind a proxy too, a server that does not answer the TLS handshake is given up after 10
// seconds, from when the proxy has connected to it, as in Node.js.

import assert from 'neko:assert';
import path from 'neko:path';

const PROXY_TAKES = 2000;

const proxy = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await proxy.opened;
let tunnelAt;

(async () => {
    for await (const socket of readable) {
        const { readable: request, writable } = await socket.opened;

        await request.getReader().read();
        await new Promise(resolve => setTimeout(resolve, PROXY_TAKES));
        await writable.getWriter().write(new TextEncoder().encode('HTTP/1.1 200 OK\r\n\r\n'));
        tunnelAt = performance.now();
    }
})().catch(() => {});

const env = { ...neko.env, https_proxy: `http://127.0.0.1:${localPort}` };

for (const name of [ 'HTTPS_PROXY', 'no_proxy', 'NO_PROXY' ]) {
    delete env[name];
}

const client = path.join(import.meta.dirname, 'helpers', 'fetch-error.js');
const proc = neko.spawn([ neko.exePath, 'run', client, 'https://origin.test/' ], { env, stdout: 'pipe' });
const [ error ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);
const took = performance.now() - tunnelAt;

assert.eq(error.trim(), 'TypeError: Network request failed: Timed out waiting SSL');
assert.ok(took > 9_000 && took < 14_000, `gave up after ${took} ms`);

proxy.close();
neko.exit(0);
