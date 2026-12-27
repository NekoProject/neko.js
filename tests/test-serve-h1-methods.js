import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// The methods Node's http.METHODS has, but for CONNECT.
const methods = [
    'ACL', 'BIND', 'CHECKOUT', 'COPY', 'DELETE', 'GET', 'HEAD', 'LINK', 'LOCK', 'M-SEARCH', 'MERGE', 'MKACTIVITY',
    'MKCALENDAR', 'MKCOL', 'MOVE', 'NOTIFY', 'OPTIONS', 'PATCH', 'POST', 'PROPFIND', 'PROPPATCH', 'PURGE', 'PUT',
    'QUERY', 'REBIND', 'REPORT', 'SEARCH', 'SOURCE', 'SUBSCRIBE', 'TRACE', 'UNBIND', 'UNLINK', 'UNLOCK', 'UNSUBSCRIBE',
];
const seen = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        seen.push(`${req.method} ${new URL(req.url).pathname}`);

        return new Response('ok');
    },
});

// All on one connection: no request may find anything of the one before it.
await rawHttp1(server.port, methods.map((method, i) =>
    `${method} /${i} HTTP/1.1\r\nHost: x\r\n${i === methods.length - 1 ? 'Connection: close\r\n' : ''}\r\n`).join(''));

assert.eq(seen.join('\n'), methods.map((method, i) => `${method} /${i}`).join('\n'), 'the handler gets every method');
