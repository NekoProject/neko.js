import assert from 'neko:assert';

// Only null and undefined mean that there is no body: any other value that is
// false in a condition is converted to a string like the rest.

const url = 'http://localhost/';
const cases = [ [ 0, '0' ], [ -0, '0' ], [ 0n, '0' ], [ NaN, 'NaN' ], [ false, 'false' ], [ '', '' ] ];
const type = 'text/plain;charset=UTF-8';

const server = neko.serve({
    port: 0,
    fetch: async request => Response.json([ request.headers.get('content-type'), await request.text() ]),
});
const replyServer = neko.serve({
    port: 0,
    fetch: request => new Response(cases[new URL(request.url).searchParams.get('i')][0]),
});

for (const [ i, [ body, expected ] ] of cases.entries()) {
    const name = typeof body === 'string' ? 'an empty string' : `${typeof body} ${expected}`;
    const old = new Request(url, { method: 'POST', body: 'old' });
    const targets = {
        'Response': new Response(body),
        'Response.clone()': new Response(body).clone(),
        'Request': new Request(url, { method: 'POST', body }),
        'Request.clone()': new Request(url, { method: 'POST', body }).clone(),
        'Request made from another': new Request(old, { body }),
    };

    for (const [ target, object ] of Object.entries(targets)) {
        assert.ok(object.body instanceof ReadableStream, `${target}, ${name}: body`);
        assert.eq(object.headers.get('content-type'), type, `${target}, ${name}: Content-Type`);
        assert.eq(await object.text(), expected, `${target}, ${name}`);
        assert.ok(object.bodyUsed, `${target}, ${name}: bodyUsed`);
    }

    assert.ok(!old.bodyUsed, `${name}: the body it replaces is not used`);

    for (const method of [ 'GET', 'HEAD' ]) {
        assert.throws(() => new Request(url, { method, body }), TypeError, `${method}, ${name}`);
    }

    const sent = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', body });

    assert.eq(await sent.json(), [ type, expected ], `fetch(), ${name}`);

    const reply = await fetch(`http://127.0.0.1:${replyServer.port}/?i=${i}`);

    assert.eq(reply.headers.get('content-type'), type, `neko.serve, ${name}: Content-Type`);
    assert.eq(await reply.text(), expected, `neko.serve, ${name}`);
}

for (const body of [ null, undefined ]) {
    for (const object of [ new Response(body), new Request(url, { body }), new Request(url, { method: 'POST', body }) ]) {
        const name = `${object.constructor.name}, ${body}`;

        assert.is(object.body, null, name);
        assert.is(object.headers.get('content-type'), null, `${name}: Content-Type`);
    }

    const old = new Request(url, { method: 'POST', body: 'old' });

    assert.eq(await new Request(old, { body }).text(), 'old', `${body} keeps the body of the other Request`);
}

await Promise.all([ server.close(), replyServer.close() ]);
