// Fixture for test-fetch-cookie-jar-contended.js.
//
// Runs in a child process with an isolated NEKO_HOME. The jar has cookies for
// as many paths as there are requests: what one request has read from the file
// is kept in memory, so each needs cookies that none before it had. Meanwhile
// a Worker replaces the jar again and again, as other processes do.
// Prints the error or the Cookie header of each request.
import path from 'neko:path';

import cert from '../fixtures/server-cert.pem' with { type: 'text' };
import key from '../fixtures/server-key.pem' with { type: 'text' };

const [ protocol, requests ] = neko.args.slice(-2);

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ protocol ] },
    fetch: req => new Response(req.headers.get('cookie') ?? ''),
});

const replacer = new Worker(path.join(import.meta.dirname, 'cookie-jar-replacer.js'));

replacer.postMessage(path.join(neko.env.NEKO_HOME, 'cookies.txt'));
await new Promise(resolve => {
    replacer.onmessage = resolve;
});

const results = [];

for (let i = 0; i < Number(requests); i++) {
    try {
        const res = await fetch(`https://127.0.0.1:${server.port}/p${i}`, { allowInsecure: true, credentials: 'include' });

        results.push({ cookie: await res.text() });
    } catch (e) {
        results.push({ error: e.message });
    }
}

replacer.terminate();
await server.close();

console.log(JSON.stringify(results));
