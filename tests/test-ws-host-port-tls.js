// As test-ws-host-port.js, over TLS. The host the certificate is checked against
// still has no port.

import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';

const hosts = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch(req, { server }) {
        hosts.push(req.headers.get('host'));
        server.upgrade(req);
    },
    websocket: { message() {} },
});

const code = `const ws = new WebSocket('wss://127.0.0.1:${server.port}/');
ws.onopen = () => { console.log('open'); ws.close(); };
ws.onerror = e => console.log(e.message);`;
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ], {
    env: { NEKO_CA_BUNDLE: path.join(import.meta.dirname, 'fixtures', 'ca.pem') },
});

assert.eq(stdout, 'open', stderr);
assert.eq(hosts, [ `127.0.0.1:${server.port}` ]);

await server.close();
