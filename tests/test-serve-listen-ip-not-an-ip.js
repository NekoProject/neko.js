// The server used to start, but on no port.
import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const kNotIPs = [ '', 'localhost', 'nonsense', 'lo', '*', '127.0.0.300', '127.1', ' 127.0.0.1', '127.0.0.1:80', '[::1]', null ];

for (const options of [ {}, { tls: { cert, key }, http3: true } ]) {
    for (const listenIp of kNotIPs) {
        assert.throws(
            () => neko.serve({ ...options, listenIp, fetch: () => new Response() }),
            /^TypeError: listenIp must be an IP address$/,
            `listenIp ${JSON.stringify(listenIp)}`,
        );
    }
}
