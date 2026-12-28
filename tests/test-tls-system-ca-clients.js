import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { fetchText, withServer } from './helpers/system-ca.js';


// Everything that trusts the default CAs trusts the ones installed in the system.
await withServer('trusted', async server => {
    const run = (...args) => runProgram([ neko.exePath, ...args ], { env: { TLS_PORT: String(server.port) } });
    const clients = {
        WebSocket: [ 'open', () => run('eval', `const ws = new WebSocket('wss://127.0.0.1:${server.port}/');
            ws.onopen = () => { console.log('open'); ws.close(); };
            ws.onerror = e => console.log(e.message);`) ],
        TLSSocket: [ 'connected', () => run('run', path.join(import.meta.dirname, 'helpers', 'tls-connect.js')) ],
        'an import': [ 'hello', () => run('eval',
            `import('https://127.0.0.1:${server.port}/mod.js').then(m => console.log(m.default));`) ],
        'a Worker': [ 'export default "hello";', () => fetchText(server, {}, 'fetch-text-in-worker.js') ],
    };

    for (const [ name, [ expected, connect ] ] of Object.entries(clients)) {
        const { stdout, stderr } = await connect();

        assert.eq(stdout, expected, `trusted by ${name}: ${stderr}`);
    }
}, {
    fetch(req, { server }) {
        if (req.headers.has('upgrade')) {
            server.upgrade(req);

            return;
        }

        return new Response('export default "hello";', { headers: { 'content-type': 'text/javascript' } });
    },
    websocket: { message() {} },
});
