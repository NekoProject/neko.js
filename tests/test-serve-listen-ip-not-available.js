// libwebsockets doesn't know this way to write an IPv6 address, and took it for a network interface that may
// appear later. The server started, but on no port.
import assert from 'neko:assert';

for (const port of [ 0, 18534 ]) {
    assert.throws(() => neko.serve({ port, listenIp: '::192.0.2.1', fetch: () => new Response() }), e => typeof e.code === 'string');
}
