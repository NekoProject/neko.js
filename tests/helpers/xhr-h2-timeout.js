// Sets the timeout of two of three XMLHttpRequests that share an HTTP/2 connection while they
// wait for the rest of their responses, and prints how each one ended.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

const finish = Promise.withResolvers();

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: (req, info) => new Response(new ReadableStream({
        async start(controller) {
            controller.enqueue(new TextEncoder().encode(`version ${info.httpVersion}`));

            if (new URL(req.url).pathname === '/finished') {
                await finish.promise;
                controller.close();
            }
        },
    })),
});

function request(path) {
    const xhr = new XMLHttpRequest();
    const progress = Promise.withResolvers();
    const end = Promise.withResolvers();

    xhr.onprogress = progress.resolve;
    xhr.onload = xhr.onerror = xhr.ontimeout = e => end.resolve(e.type);
    xhr.open('GET', `https://127.0.0.1:${server.port}${path}`);
    xhr.send();

    return { xhr, progress: progress.promise, end: end.promise };
}

const opener = request('/opener');
const second = request('/second');
const finished = request('/finished');

await Promise.all([ opener, second, finished ].map(r => r.progress));

for (const { xhr, end } of [ opener, second ]) {
    xhr.timeout = 80;
    console.log(await end);
}

finish.resolve();
console.log(await finished.end, finished.xhr.responseText);
await server.close();
