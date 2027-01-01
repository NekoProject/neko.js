// Prints the port it serves HTTPS and HTTP/3 on. Answers /large with 1 MB, and any other GET with how many
// requests for / it got.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

let requests = 0;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    http3: true,
    fetch(req) {
        const { pathname } = new URL(req.url);

        if (pathname === '/') {
            requests++;
        }

        return new Response(pathname === '/large' ? 'x'.repeat(1 << 20) : String(requests));
    },
});

console.log(server.port);
