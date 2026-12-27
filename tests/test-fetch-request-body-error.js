// A request body stream that fails is a failed request, not an aborted one:
// fetch() rejects with a TypeError that has the stream's error as its cause.
import assert from 'neko:assert';

const never = new Promise(() => {});
const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => never });

async function rejection(error, init) {
    try {
        await fetch(`http://127.0.0.1:${server.port}/`, {
            method: 'POST',
            duplex: 'half',
            body: new ReadableStream({
                async pull() {
                    throw error;
                },
            }),
            ...init,
        });
    } catch (e) {
        return e;
    }

    assert.fail('fetch should reject');
}

try {
    for (const init of [ {}, { signal: new AbortController().signal } ]) {
        for (const cause of [ new Error('body broke'), 'a string', undefined ]) {
            const label = `${cause}, ${init.signal ? 'signal' : 'no signal'}`;
            const error = await rejection(cause, init);

            assert.ok(error instanceof TypeError, `${label}: TypeError`);
            assert.ok(Object.hasOwn(error, 'cause'), `${label}: has a cause`);
            assert.is(error.cause, cause, `${label}: cause is what the stream failed with`);
        }
    }

    // The standard makes an exception for a stream that was itself aborted.
    const aborted = new DOMException('inner', 'AbortError');

    assert.is(await rejection(aborted), aborted, 'AbortError stays one');
} finally {
    await server.close();
}
