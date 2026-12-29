// Prints the port it serves HTTPS on, with the argument http3 also HTTP/3. Never answers a POST, and a GET with how many of them it got.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

let uploads = 0;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    http3: neko.args.at(-1) === 'http3',
    fetch(req) {
        if (req.method === 'GET') {
            return new Response(String(uploads));
        }

        uploads++;

        return new Promise(() => {});
    },
});

console.log(server.port);
