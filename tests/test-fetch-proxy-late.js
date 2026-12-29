// A proxy may take long to connect to the server: it has 300 seconds, as in Node.js, not
// the 15 that lws gives it by default.

import assert from 'neko:assert';
import path from 'neko:path';

const PROXY_TAKES = 17_000;

const proxy = await neko.listen('tcp', '127.0.0.1', 0);
const { readable, localPort } = await proxy.opened;

(async () => {
    for await (const socket of readable) {
        const { readable: requests, writable } = await socket.opened;
        const reader = requests.getReader();
        const writer = writable.getWriter();
        const send = text => writer.write(new TextEncoder().encode(text));

        await reader.read();
        await new Promise(resolve => setTimeout(resolve, PROXY_TAKES));
        await send('HTTP/1.1 200 OK\r\n\r\n');

        // What follows is for the server, which this plays too.
        await reader.read();
        await send('HTTP/1.1 204 No Content\r\n\r\n');
    }
})().catch(() => {});

const env = { ...neko.env, http_proxy: `http://127.0.0.1:${localPort}` };

for (const name of [ 'HTTP_PROXY', 'no_proxy', 'NO_PROXY' ]) {
    delete env[name];
}

const client = path.join(import.meta.dirname, 'helpers', 'fetch-error.js');
const proc = neko.spawn([ neko.exePath, 'run', client, 'http://origin.test/' ], { env, stdout: 'pipe' });
const [ result ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

assert.eq(result.trim(), '204');

proxy.close();
neko.exit(0);
