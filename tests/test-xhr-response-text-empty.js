// Without any text, responseText and a response of type text are empty strings: before
// the response, and after one that has no body.
import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response(null),
});

try {
    for (const responseType of [ '', 'text' ]) {
        const { promise, resolve, reject } = Promise.withResolvers();
        const xhr = new XMLHttpRequest();
        const check = when => {
            assert.eq(xhr.responseText, '', `'${responseType}', ${when}: responseText`);
            assert.eq(xhr.response, '', `'${responseType}', ${when}: response`);
        };

        xhr.responseType = responseType;
        check('unsent');
        xhr.open('GET', `http://127.0.0.1:${server.port}/`);
        check('opened');
        xhr.onload = resolve;
        xhr.onerror = () => reject(new Error('the request failed'));
        xhr.send();
        await promise;
        assert.eq(xhr.status, 200, 'status');
        check('loaded');
    }
} finally {
    await server.close();
}
