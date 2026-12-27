import assert from 'neko:assert';
import { concat, gzip } from './helpers/gzip.js';

// A gzip body can have several members, one after the other (RFC 1952). All of them are
// the body, wherever it is cut on the way. What follows is another member, or an error,
// unless it is padding that starts with a zero byte.

const long = 'long '.repeat(20000);
const [ first, second, empty, large ] = await Promise.all([ 'first,', 'second', '', long ].map(gzip));
const damaged = second.slice();

damaged[damaged.length - 6] ^= 1; // its checksum

const garbage = new TextEncoder().encode('garbage');
const bodies = {
    'two members': [ concat(first, second), 'first,second' ],
    'empty members': [ concat(empty, first, empty, empty, second, empty), 'first,second' ],
    'long members': [ concat(large, first, large), `${long}first,${long}` ],
    'zeros behind': [ concat(first, second, new Uint8Array(10)), 'first,second' ],
    'zeros, then anything': [ concat(first, new Uint8Array(1), garbage), 'first,' ],
    'a line break behind': [ concat(first, new Uint8Array([ 10 ])), 'first,' ],
    'garbage behind': [ concat(first, garbage), null ],
    'a damaged second member': [ concat(first, damaged), null ],
    'a damaged first member': [ concat(damaged, first), null ],
};

function inChunks(bytes, size) {
    let offset = 0;

    return new ReadableStream({
        pull(controller) {
            if (offset >= bytes.length) {
                controller.close();
            } else {
                controller.enqueue(bytes.slice(offset, offset += size));
            }
        },
    });
}

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => {
        const { searchParams } = new URL(req.url);
        const [ bytes ] = bodies[searchParams.get('body')];
        const size = Number(searchParams.get('size'));

        return new Response(size ? inChunks(bytes, size) : bytes, { headers: { 'content-encoding': 'gzip' } });
    },
});

try {
    for (const [ name, [ bytes, expected ] ] of Object.entries(bodies)) {
        for (const size of bytes.length < 200 ? [ 0, 1, 7, first.length ] : [ 0, 100 ]) {
            const url = `http://127.0.0.1:${server.port}/?${new URLSearchParams({ body: name, size })}`;
            const response = await fetch(url);
            const result = await response.text().catch(e => e);

            if (expected === null) {
                assert.ok(result instanceof TypeError, `${name} in chunks of ${size}: ${result}`);
            } else {
                assert.ok(result === expected, `${name} in chunks of ${size}: ${String(result).slice(0, 50)}`);
            }
        }
    }
} finally {
    await server.close();
}
