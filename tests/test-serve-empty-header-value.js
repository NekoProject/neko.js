import assert from 'neko:assert';
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { rawHttp1 } from './helpers/raw-http1.js';
import { rawH2Request } from './helpers/raw-h2-client.js';

// The handler gets a header whose value is empty as such, and not as one that is not
// there, over HTTP/1.1 and HTTP/2. libwebsockets knows Accept, but not X-Test.

const fetch = req => new Response(JSON.stringify([ 'accept', 'x-test', 'x-absent' ].map(name => req.headers.get(name))));

{
    await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch });
    const answer = await rawHttp1(server.port, 'GET / HTTP/1.1\r\nHost: a\r\nAccept:\r\nX-Test: \r\nConnection: close\r\n\r\n');

    assert.eq(answer.split('\r\n\r\n')[1], '["","",null]', 'HTTP/1.1');
}

{
    await using server = neko.serve({ port: 0, listenIp: '127.0.0.1', tls: { cert, key }, fetch });
    const answer = await rawH2Request(server.port, 'GET', '/', undefined, { headers: [ [ 'accept', '' ], [ 'x-test', '' ] ] });

    assert.eq(answer, '["","",null]', 'HTTP/2');
}
