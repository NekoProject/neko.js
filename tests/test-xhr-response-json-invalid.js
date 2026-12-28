import assert from 'neko:assert';

// With a responseType of 'json', a body that is not JSON gives null. Reading
// the response never throws.

const utf16 = new Uint8Array([ 0xff, 0xfe, 0x7b, 0, 0x7d, 0 ]); // {}

const bodies = [
    [ 'one brace', '{', null ],
    [ 'cut off', '{"test":"foo"', null ],
    [ 'text after it', '{} x', null ],
    [ 'HTML', '<!doctype html>', null ],
    [ 'whitespace', ' \n', null ],
    [ 'empty', '', null ],
    [ 'no body', null, null ],
    [ 'UTF-16', utf16, null ],
    [ 'null', 'null', null ],
    [ 'false', 'false', false ],
    [ 'BOM', '\ufeff{"a":1}', { a: 1 } ],
    [ 'not ASCII', '{"日本語":"にほんご"}', { 日本語: 'にほんご' } ],
];

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(request) {
        const [ , body ] = bodies[new URL(request.url).searchParams.get('n')];

        return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-16le' } });
    },
});

// One object for all of them: nothing of a response may stay for the next one.
const xhr = new XMLHttpRequest();

xhr.responseType = 'json';

try {
    for (const [ n, [ name, , expected ] ] of bodies.entries()) {
        const { promise, resolve } = Promise.withResolvers();
        const seen = [];

        xhr.onload = xhr.onerror = ({ type }) => seen.push(type);
        xhr.onloadend = resolve;
        xhr.open('GET', `http://127.0.0.1:${server.port}/?n=${n}`);
        xhr.send();
        await promise;

        assert.deepEqual(seen, [ 'load' ], `${name}: events`);
        assert.eq(xhr.status, 200, `${name}: status`);
        assert.deepEqual(xhr.response, expected, `${name}: response`);
        assert.ok(xhr.response === xhr.response, `${name}: the same value every time`);
    }
} finally {
    await server.close();
}
