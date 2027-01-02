// The error names the reason. On Windows, it was `wsaerrno 0`.
import assert from 'neko:assert';

const server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response('ok') });
const { port } = server;

await server.close();

const ws = new WebSocket(`ws://127.0.0.1:${port}/`);
const error = await new Promise(resolve => {
    ws.onerror = resolve;
});

assert.ok(/^conn fail: (WSA)?ECONNREFUSED$/.test(error.message), `the message of the event: ${error.message}`);
