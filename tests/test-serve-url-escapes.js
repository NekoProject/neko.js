import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';
import { targets } from './helpers/request-targets.js';

// request.url has the path and the query as the client sent them. Without the escapes, a "%23" would
// end the path and a "%26" begin another parameter.

await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: req => new Response(req.url) });

for (const target of targets) {
    const answer = await rawHttp1(server.port, `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

    assert.eq(answer.split('\r\n\r\n')[1], `http://x${target}`);
}
