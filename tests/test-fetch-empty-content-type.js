import assert from 'neko:assert';

// An empty Content-Type is one the caller set: the type of the body doesn't replace it.
// https://fetch.spec.whatwg.org/#dom-response

const headers = { 'Content-Type': '' };

const bodies = {
    string: 'data',
    URLSearchParams: new URLSearchParams('a=b'),
    FormData: new FormData(),
    Blob: new Blob([ 'data' ], { type: 'x/y' }),
};

for (const [ name, body ] of Object.entries(bodies)) {
    const response = new Response(body, { headers });
    const request = new Request('http://localhost/', { method: 'POST', body, headers });

    assert.eq(response.headers.get('content-type'), '', `Response: ${name}`);
    assert.eq(response.clone().headers.get('content-type'), '', `Response.clone(): ${name}`);
    assert.eq(request.headers.get('content-type'), '', `Request: ${name}`);
    assert.eq(request.clone().headers.get('content-type'), '', `Request.clone(): ${name}`);
}

// It is also sent like that, both ways.

const seen = [];

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: request => {
        seen.push(request.headers.get('content-type'));

        return new Response('data', { headers });
    },
});

const response = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', body: 'data', headers });

assert.eq(await response.text(), 'data');
assert.eq(seen, [ '' ], 'request');
assert.eq(response.headers.get('content-type'), '', 'response');
