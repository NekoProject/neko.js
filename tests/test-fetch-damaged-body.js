import assert from 'neko:assert';
import { code, dynamicBlock, headers, pack } from './helpers/deflate.js';
import { concat } from './helpers/gzip.js';

// As in test-decompression-invalid-match.js and test-decompression-missing-codes.js, for a
// body that fetch decompresses itself.

const bodies = {
    'too far back': pack('110' + '0000001' + code(29, 5) + '1'.repeat(13) + '0000000'),
    'distance code 30': pack('110' + '10010001' + '0000001' + code(30, 5) + '0000000'),
    'no codes': new Uint8Array([ 5, 193, 128, 0, 0, 0, 0, 0, 144, 109, 249 ]),
    'a missing code': dynamicBlock(Array.from({ length: 257 }, (_, i) => i === 256 ? 1 : 0), [ 0 ], '1'),
};

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req) {
        const [ encoding, format, name ] = new URL(req.url).searchParams.get('body').split('/');

        return new Response(concat(headers[format], bodies[name]), { headers: { 'content-encoding': encoding } });
    },
});

try {
    for (const name of Object.keys(bodies)) {
        for (const encoding of [ 'gzip/gzip', 'deflate/deflate', 'deflate/deflate-raw' ]) {
            const body = `${encoding}/${name}`;
            const response = await fetch(`http://127.0.0.1:${server.port}/?body=${encodeURIComponent(body)}`);
            const result = await response.text().catch(e => e);

            assert.ok(result instanceof TypeError, `${body}: ${result}`);
        }
    }
} finally {
    await server.close();
}
