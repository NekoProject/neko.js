// Several requests at once to an HTTPS server, through a proxy that never answers: they wait for
// the connection of the first one, and are given up with it, after the 15 seconds that a SOCKS5
// proxy has, not after 15 seconds more.

import assert from 'neko:assert';
import path from 'neko:path';

import { startSilentServer } from './helpers/silent-server.js';

const client = path.join(import.meta.dirname, 'helpers', 'fetch-errors-at-once.js');
const proxy = await startSilentServer();
const env = { ...neko.env, https_proxy: `socks5://127.0.0.1:${proxy.port}` };

for (const name of [ 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY', 'no_proxy', 'NO_PROXY' ]) {
    delete env[name];
}

const proc = neko.spawn([ neko.exePath, 'run', client, 'https://origin.test/' ], { env, stdout: 'pipe' });
const timer = setTimeout(() => proc.kill('SIGKILL'), 22_000);
const [ errors ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

clearTimeout(timer);
assert.eq(errors, `TypeError: Network request failed: Timed out waiting for proxy 127.0.0.1:${proxy.port}\n`.repeat(3));

proxy.close();
