// Prints the ports of a server for HTTP and of one for HTTPS and HTTP/3. Runs with clock-test-lib.c.
// /now/<size> is answered at once with a body of so many bytes, /later/<size> after a while. /silent is a
// stream that sends nothing for 40 s, and /clock tells the time, both by the clock of this program.

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

const SILENCE_MS = 40_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const body = size => new Response('x'.repeat(Number(size)));
const answers = {
    now: body,
    later: size => sleep(1).then(() => body(size)),
    silent: () => new Response(new ReadableStream({
        async start(controller) {
            controller.enqueue(new TextEncoder().encode('a'));
            await sleep(SILENCE_MS);
            controller.enqueue(new TextEncoder().encode('b'));
            controller.close();
        },
    })),
    clock: () => new Response(String(performance.now())),
};
const options = {
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ , how, size ] = new URL(req.url).pathname.split('/');

        return answers[how](size);
    },
};
const http = neko.serve(options);
const https = neko.serve({ ...options, tls: { cert, key }, http3: true });

// Keeps the event loop from sleeping past the time limits.
setInterval(() => {}, 100);

console.log(`${http.port} ${https.port}`);
