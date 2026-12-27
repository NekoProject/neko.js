// A process that is out of file descriptors fails to connect at once. fetch()
// said it might be for lack of a DNS server, although the URL has an address.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response('ok') });

    try {
        const { status, stdout, stderr } = await runProgram([
            'sh', '-c', 'ulimit -n 64 && exec "$0" "$@"', neko.exePath, 'run',
            path.join(import.meta.dirname, 'helpers', 'fetch-out-of-fds.js'),
            `http://127.0.0.1:${server.port}/`, 'warm',
        ]);

        assert.eq(status.exit_status, 0, stderr);

        const [ without, after ] = stdout.split('\n');

        assert.ok(/^TypeError: Network request failed: .*\bEMFILE\b/.test(without), `the reason: ${without}`);
        assert.eq(after, 'ok', 'it works again once there are some');
    } finally {
        await server.close();
    }
}
