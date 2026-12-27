import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { serveH3ThroughRelay } from './helpers/h3-through-relay.js';

// Over HTTP/3 too, the URL is sent the way the URL class writes it. A server made
// with libwebsockets refuses a request with a line break in its :path.

const { signal, done } = deadline(15000);
const h3 = await serveH3ThroughRelay((req, info) => new Response(`${info.httpVersion} ${new URL(req.url).pathname}`));

try {
    assert.eq(await (await h3.fetch('/a b\r\nInjected: yes', { signal })).text(), '3 /a%20bInjected:%20yes');
} finally {
    done();
    await h3.close();
}
