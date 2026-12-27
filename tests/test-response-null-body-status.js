import assert from 'neko:assert';

// The statuses that never have a body can't be given one, not even an empty one.
// https://fetch.spec.whatwg.org/#initialize-a-response

for (const status of [ 204, 205, 304, '204', 204.5 ]) {
    for (const body of [ 'a', '', new Uint8Array(0), new ReadableStream() ]) {
        assert.throws(() => new Response(body, { status }), TypeError, `${status} with ${typeof body} ${body}`);
    }

    for (const body of [ null, undefined ]) {
        const response = new Response(body, { status });

        assert.eq(response.status, Math.floor(status), `${status} with ${body}: status`);
        assert.eq(response.body, null, `${status} with ${body}: body`);
        assert.eq(response.clone().body, null, `${status} with ${body}: body of a clone`);
    }
}

assert.throws(() => Response.json({}, { status: 204 }), TypeError, 'Response.json()');
