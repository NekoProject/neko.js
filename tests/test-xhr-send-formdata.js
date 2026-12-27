import assert from 'neko:assert';

// send() of a FormData: multipart/form-data that the server can take apart.

let received;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => {
        const form = await req.formData();
        const file = form.get('file');

        received = [ form.get('text'), file.name, file.type, [ ...await file.bytes() ] ];

        return new Response(null);
    },
});

const form = new FormData();

form.append('text', 'é "quoted"');
form.append('file', new File([ new Uint8Array([ 0, 0xff, 0x0d, 0x0a ]) ], 'a.bin', { type: 'x/y' }));

const { promise, resolve } = Promise.withResolvers();
const xhr = new XMLHttpRequest();

xhr.open('POST', `http://127.0.0.1:${server.port}/`);
xhr.onloadend = resolve;
xhr.send(form);

try {
    await promise;
    assert.eq(xhr.status, 200, 'status');
    assert.eq(received, [ 'é "quoted"', 'a.bin', 'x/y', [ 0, 0xff, 0x0d, 0x0a ] ], 'fields');
} finally {
    await server.close();
}
