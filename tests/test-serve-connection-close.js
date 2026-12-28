// A handler can have the HTTP/1.1 connection closed after its response, with a Connection
// header that says so, as in Node.js.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

const { signal, done } = deadline(4000); // an idle connection is closed after 5 s

const bodies = {
    '/text': () => 'text',
    '/stream': () => new Blob([ 'text' ]).stream(),
    '/none': () => null,
    '/large': () => new Uint8Array(3_000_000).fill(120),
};

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const { pathname, searchParams } = new URL(req.url);

        return new Response(bodies[pathname](), { headers: { connection: searchParams.get('says') } });
    },
});

const get = (path, says) => `GET ${path}?says=${says} HTTP/1.1\r\nHost: x\r\n\r\n`;
const answers = text => text.split('HTTP/1.1 200').length - 1;

for (const path of Object.keys(bodies)) {
    for (const says of [ 'close', 'Close', 'x-foo,close' ]) {
        // The one behind it is not answered: the client was told that there will be nothing more.
        const text = await rawHttp1(server.port, get(path, says) + get('/text', 'close'), signal);

        assert.eq(answers(text), 1, `${path}, ${says}`);
        assert.eq(text.match(/^connection: .*$/gm), [ 'connection: close' ], `${path}, ${says}`);
        assert.ok(path !== '/large' || text.endsWith(`\r\n\r\n${'x'.repeat(3_000_000)}`), 'all of the body');
        assert.ok(path !== '/stream' || text.endsWith('\r\n0\r\n\r\n'), `the end of the stream: ${text}`);
    }
}

// Nothing else in that header closes it.
const text = await rawHttp1(server.port, get('/text', 'closed') + get('/text', 'close'), signal);

assert.eq(answers(text), 2);

done();
