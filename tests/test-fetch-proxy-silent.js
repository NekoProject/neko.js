// A proxy that takes the connection but never answers: the error says that it
// was the proxy, and which one, but not the password for it.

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

async function failure(scheme) {
    const env = { ...neko.env, https_proxy: `${scheme}://user:secret@127.0.0.1:${localPort}` };

    for (const name of [ 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY', 'no_proxy', 'NO_PROXY' ]) {
        delete env[name];
    }

    const proc = neko.spawn([ neko.exePath, 'run', client, 'https://origin.test/' ], { env, stdout: 'pipe' });

    return (await Promise.all([ proc.stdout.text(), proc.wait() ]))[0].trim();
}

// Each takes the 15 s that lws gives a proxy to answer.
const failures = await Promise.all([ failure('http'), failure('socks5') ]);
const expected = `TypeError: Network request failed: Timed out waiting for proxy 127.0.0.1:${localPort}`;

assert.eq(failures[0], expected, 'an HTTP proxy');
assert.eq(failures[1], expected, 'a SOCKS5 proxy');
assert.eq(accepted.length, 2, 'both connected to the proxy');

accepted.forEach(socket => socket.close());
proxy.close();
