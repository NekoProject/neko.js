// The soft limit on open files is low on many systems, 256 on macOS. neko raises
// it to what the hard limit allows, so that it does not run out of descriptors
// with that many requests at once.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const count = 200;
    const all = Promise.withResolvers();
    let arrived = 0;

    // Answers once all requests are there, so that each needs its own connection.
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch: async () => {
            if (++arrived === count) {
                all.resolve();
            }

            await all.promise;

            return new Response('ok');
        },
    });

    try {
        // The requests that arrived are let go when the others failed.
        const timer = setTimeout(all.resolve, 10_000);
        const { status, stdout, stderr } = await runProgram([
            'sh', '-c', 'ulimit -Sn 64 && exec "$0" "$@"', neko.exePath, 'run',
            path.join(import.meta.dirname, 'helpers', 'fetch-many.js'),
            `http://127.0.0.1:${server.port}/`, String(count),
        ]);

        clearTimeout(timer);

        assert.eq(status.exit_status, 0, stderr);
        assert.eq(stdout, String(count), `answered: ${stderr}`);
    } finally {
        await server.close();
    }
}
