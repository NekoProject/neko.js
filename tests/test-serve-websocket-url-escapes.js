import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { targets } from './helpers/request-targets.js';

// As test-serve-url-escapes.js, in a WebSocket upgrade.

const { signal, done } = deadline(10000);

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: {
        open(ws) {
            ws.sendText(ws.data);
        },
        message() {},
    },
    fetch(req, { server }) {
        server.upgrade(req, { data: req.url });
    },
});

for (const target of targets) {
    const url = `ws://127.0.0.1:${server.port}${target}`;
    const ws = new WebSocket(url);
    const seen = await new Promise((resolve, reject) => {
        ws.onmessage = e => resolve(e.data);
        ws.onerror = () => reject(new Error(`${target}: WebSocket error`));
        signal.addEventListener('abort', () => reject(signal.reason));
    });

    ws.close();
    assert.eq(seen, url.replace('ws:', 'http:'));
}

done();
