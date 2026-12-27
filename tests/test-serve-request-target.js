import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// The target of a request can be a whole URL, which takes the place of the Host, or the "*" of an OPTIONS
// that is about the server (RFC 9112 §3.2). What is neither of these nor a path is refused, as by Node.

const { signal, done } = deadline(5000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: {},
    fetch: req => new Response(req.url),
});

const targets = {
    '/a?b': 'http://x/a?b',
    '//a/b': 'http://x//a/b',
    '*': 'http://x/',
    'http://y/a?b': 'http://y/a?b',
    'HTTPS://y:81?b': 'https://y:81/?b',
    'http://y': 'http://y/',
    'a/b': null,
    '.evil/a': null,
    '@evil/a': null,
    'http:a': null,
    'http:///a': null,
    'http://user@y/a': null,
    'http://y\\admin?/a': null,
};

for (const [ target, url ] of Object.entries(targets)) {
    for (const upgrade of [ '', 'Connection: Upgrade\r\nUpgrade: websocket\r\n' ]) {
        const answers = await rawHttp1(server.port, `OPTIONS ${target} HTTP/1.1\r\nHost: x\r\n${upgrade}\r\n` +
            'GET /next HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', signal);
        const [ , body ] = answers.split('\r\n\r\n');

        assert.eq(answers.split(' ')[1], url ? '200' : '400', target);
        assert.ok(body.startsWith(`${url ?? 'Bad Request'}HTTP/1.1 200`), `${target}: ${body}`);
    }
}

done();
