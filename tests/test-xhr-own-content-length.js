// A page can't set Host or Content-Length on an XMLHttpRequest, a browser ignores
// them. Here they went out as a second one.
import assert from 'neko:assert';

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: async req => new Response(
        [ req.headers.get('host'), req.headers.get('content-length'), await req.text() ].join(' ')),
});

try {
    const xhr = new XMLHttpRequest();

    xhr.open('POST', `http://127.0.0.1:${server.port}/`);
    xhr.setRequestHeader('Host', 'own.example');
    xhr.setRequestHeader('Content-Length', '3');
    xhr.timeout = 5000;

    await new Promise(resolve => {
        xhr.onloadend = resolve;
        xhr.send('data');
    });

    assert.eq(xhr.responseText, `127.0.0.1:${server.port} 4 data`);
} finally {
    await server.close();
}
