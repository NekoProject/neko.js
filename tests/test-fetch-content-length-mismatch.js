// A Content-Length set by the caller that is not the length of the body, or no
// number at all, rejects fetch() before anything is sent, as in Node.
import assert from 'neko:assert';

let requests = 0;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => {
        requests++;

        return new Response('ok');
    },
});

try {
    for (const length of [ '3', '5', '', 'abc', '-4', '4.5', '+4', '4, 4', '99999999999999999999' ]) {
        const error = await fetch(`http://127.0.0.1:${server.port}/`, {
            method: 'POST',
            body: 'data',
            headers: { 'content-length': length },
            signal: AbortSignal.timeout(5000),
        }).catch(e => e);

        assert.ok(error instanceof TypeError, `"${length}" rejects with a TypeError: ${error}`);
        assert.ok(/content-length/i.test(error.message), `"${length}": ${error.message}`);
    }

    assert.eq(requests, 0, 'nothing was sent');
} finally {
    await server.close();
}
