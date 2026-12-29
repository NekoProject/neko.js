// A port that something other than neko.serve() listens on. The error used to have no code.
import assert from 'neko:assert';

const socket = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort: port } = await socket.opened;

assert.throws(() => neko.serve({ port, listenIp: '127.0.0.1', fetch: () => new Response() }), {
    code: 'EADDRINUSE',
    message: 'EADDRINUSE: address already in use',
});

socket.close();
