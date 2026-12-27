import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The cache mode of a request does not change its URL. neko has no cache, but like
// Node it asks those on the way for a fresh response, unless the caller's own
// headers say something else.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const [ method, path ] = head.split(' ');
        const headers = head.split('\r\n').filter(line => /^(cache-control|pragma):/i.test(line)).join(', ');

        await conn.body(Number(/^content-length: (\d+)$/im.exec(head)?.[1] ?? 0));
        await conn.write(`HTTP/1.1 200 OK\r\nX-Path: ${path}\r\nX-Got: ${headers}\r\nContent-Length: 0\r\n\r\n`);
        assert.ok([ 'GET', 'HEAD', 'POST' ].includes(method), method);
    }
});

const FRESH = 'pragma: no-cache, cache-control: no-cache';

async function check(input, init, path, headers, name) {
    const response = await fetch(input, init);

    assert.eq(response.headers.get('x-path'), path, `${name}: path`);
    assert.eq(response.headers.get('x-got'), headers, `${name}: headers`);
}

try {
    for (const [ cache, headers ] of Object.entries({
        'default': '',
        'force-cache': '',
        'no-cache': 'cache-control: max-age=0',
        'no-store': FRESH,
        'reload': FRESH,
    })) {
        for (const path of [ '/a?_=123', '/a?x=1', '/a' ]) {
            const url = new URL(path, server.url).href;
            const request = new Request(url, { cache });

            assert.eq(request.url, url, `${cache}: URL of the Request`);
            assert.eq(request.cache, cache);
            assert.deepEqual([ ...request.headers ], [], `${cache}: headers of the Request`);

            await check(url, { cache }, path, headers, `fetch(), ${cache}`);
            await check(url, { cache, method: 'HEAD' }, path, headers, `HEAD, ${cache}`);
            await check(url, { cache, method: 'POST', body: 'x' }, path, headers, `POST, ${cache}`);
            await check(request.clone(), undefined, path, headers, `clone of a Request, ${cache}`);
            await check(request, undefined, path, headers, `Request, ${cache}`);
        }
    }

    const request = new Request(server.url, { cache: 'no-store' });

    assert.eq(new Request(server.url).cache, 'default');
    await check(request, { cache: 'no-cache' }, '/', 'cache-control: max-age=0', 'the options win');

    const own = { cache: 'no-store', headers: { 'cache-control': 'max-age=7' } };

    await check(server.url, own, '/', 'cache-control: max-age=7, pragma: no-cache', 'own Cache-Control');
} finally {
    server.close();
}
