// A proxy that takes the connection but never answers: the error says that it
// was the proxy, and which one, but not the password for it. This is a SOCKS5
// proxy, which has 15 s to answer. An HTTP proxy has 300 s, too long for a test.

import assert from 'neko:assert';
import path from 'neko:path';

const client = path.join(import.meta.dirname, 'helpers', 'fetch-error.js');

const proxy = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await proxy.opened;
const accepted = [];

(async () => {
    for await (const socket of readable) {
        accepted.push(socket);
    }
})().catch(() => {});

const env = { ...neko.env, https_proxy: `socks5://user:secret@127.0.0.1:${localPort}` };

for (const name of [ 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY', 'no_proxy', 'NO_PROXY' ]) {
    delete env[name];
}

const proc = neko.spawn([ neko.exePath, 'run', client, 'https://origin.test/' ], { env, stdout: 'pipe' });
const [ error ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

assert.eq(error.trim(), `TypeError: Network request failed: Timed out waiting for proxy 127.0.0.1:${localPort}`);
assert.eq(accepted.length, 1, 'connected to the proxy');

accepted.forEach(socket => socket.close());
proxy.close();
