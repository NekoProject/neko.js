import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { rawHttp1 } from './helpers/raw-http1.js';

// The headers of a handler do not change how its response is sent. They are often those of a response
// from elsewhere, which had another length or was sent in chunks.

const { signal, done } = deadline(5000);
const headers = { 'x-kept': 'yes', 'connection': 'keep-alive', 'keep-alive': 'timeout=9', 'transfer-encoding': 'chunked' };
const bodies = { '/whole': 'hello world', '/none': null };

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const { pathname, searchParams } = new URL(req.url);

        return new Response(bodies[pathname], { headers: { ...headers, 'content-length': searchParams.get('says') } });
    },
});

// Two on one connection: the second is only found where the first really ends.
const get = (path, close = '') => `GET ${path} HTTP/1.1\r\nHost: x\r\n${close}\r\n`;

for (const [ path, body ] of Object.entries(bodies)) {
    for (const says of [ 5, 500 ]) {
        const url = `${path}?says=${says}`;
        const answers = await rawHttp1(server.port, get(url) + get(url, 'Connection: close\r\n'), signal);
        const answer = `content-length: ${body?.length ?? 0}\r\n\r\n${body ?? ''}`;

        assert.eq(answers.split(answer).length, 3, `${url}: ${answers}`);
        assert.eq(answers.match(/^x-kept: yes\r$/gm).length, 2, url);
        assert.ok(!/^(connection|keep-alive|transfer-encoding):/im.test(answers), `${url}: ${answers}`);
    }
}

done();
