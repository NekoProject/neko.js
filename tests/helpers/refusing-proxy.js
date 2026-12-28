// A proxy that refuses every request, to see which of them a program sends to it.

import { createScriptedH1Server } from './scripted-h1-server.js';

export async function createRefusingProxy() {
    let requests = 0;
    const server = await createScriptedH1Server(async conn => {
        if (await conn.head() !== undefined) {
            requests++;
            await conn.write('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
        }

        conn.close();
    });

    return {
        close: server.close,
        requests: () => requests,

        // Resolves with what code prints in a process that has this proxy and no_proxy.
        async eval(code, no_proxy) {
            const env = { ...neko.env };

            for (const name of Object.keys(env)) {
                if (name.toLowerCase().endsWith('_proxy')) {
                    delete env[name];
                }
            }

            env.http_proxy = server.url;
            env.no_proxy = no_proxy;

            const proc = neko.spawn([ neko.exePath, 'eval', code ], { env, stdout: 'pipe', stderr: 'inherit' });
            const [ stdout ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

            return stdout.trim();
        },
    };
}
