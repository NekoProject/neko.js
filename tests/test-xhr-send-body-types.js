import assert from 'neko:assert';

// What send() makes of each type of body: the bytes, and the Content-Type when
// the caller set none.
// https://fetch.spec.whatwg.org/#concept-bodyinit-extract

const seen = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        seen.push([ req.headers.get('content-type'), await req.text() ]);

        return new Response(null);
    },
});

function send(body) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.open('POST', `http://127.0.0.1:${server.port}/`);
    xhr.onloadend = () => resolve(xhr.status);
    xhr.send(body);

    return promise;
}

const text = 'text/plain;charset=UTF-8';
const bytes = new TextEncoder().encode('<data>');
const inner = [ bytes.buffer, 1, 4 ];

const cases = [
    [ 'string', 'aé', text, 'aé' ],
    [ 'empty string', '', text, '' ],
    [ 'number', 0, text, '0' ],
    [ 'object', { toString: () => 'object' }, text, 'object' ],
    [ 'ArrayBuffer', bytes.buffer, null, '<data>' ],
    [ 'empty ArrayBuffer', new ArrayBuffer(0), null, '' ],
    [ 'Uint8Array', new Uint8Array(...inner), null, 'data' ],
    [ 'Uint16Array', new Uint16Array(bytes.buffer, 2, 2), null, 'ata>' ],
    [ 'DataView', new DataView(...inner), null, 'data' ],
    [ 'Blob', new Blob([ 'data' ], { type: 'x/y' }), 'x/y', 'data' ],
    [ 'Blob without a type', new Blob([ 'data' ]), null, 'data' ],
    [ 'URLSearchParams', new URLSearchParams({ a: 'b c' }), 'application/x-www-form-urlencoded;charset=UTF-8', 'a=b+c' ],
    [ 'null', null, null, '' ],
    [ 'undefined', undefined, null, '' ],
];

try {
    for (const [ name, body, type, received ] of cases) {
        assert.eq(await send(body), 200, `${name}: status`);
        assert.eq(seen.splice(0), [ [ type, received ] ], `${name}: Content-Type and body`);
    }
} finally {
    await server.close();
}
