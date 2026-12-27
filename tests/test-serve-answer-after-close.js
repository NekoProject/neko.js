import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// A handler that closes the server can still answer the request it is at, if it does so right away.

const { signal, done } = deadline(5000);

for (const body of [ null, 'bye' ]) {
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch() {
            server.close();

            return new Response(body);
        },
    });
    const answer = await rawHttp1(server.port, 'GET / HTTP/1.1\r\nHost: x\r\n\r\n', signal);

    assert.ok(answer.startsWith('HTTP/1.1 200 OK\r\n'), answer);
    assert.ok(answer.endsWith(`\r\n\r\n${body ?? ''}`), answer);
}

done();
