// Over HTTP/2 a header is only left out if it is transfer-encoding, not if its name is the
// first part of that.

import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };

const names = [ 't', 'trans', 'transfer', 'transfer-', 'transfer-encodin', 'transfer-encodings' ];
const headers = Object.fromEntries(names.map(name => [ name, 'yes' ]));
const lost = got => names.filter(name => got.get(name) !== 'yes');

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key, alpn: [ 'h2' ] },
    fetch: req => Response.json(lost(req.headers), { headers }),
});

const res = await fetch(`https://127.0.0.1:${server.port}/`, { allowInsecure: true, headers });

assert.eq(await res.json(), [], 'lost in the request');
assert.eq(lost(res.headers), [], 'lost in the response');
