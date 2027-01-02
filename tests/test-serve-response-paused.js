// A client may pause while it takes a response, eg, a browser a large download. Like Node, the server waits for
// as long as that takes. lws would give up after 30 s, more than a test may take: the clock of the server runs
// ten times as fast here.

import assert from 'neko:assert';
import path from 'neko:path';

import { requestOverH3 } from './helpers/h3-client.js';
import { rawH2Request } from './helpers/raw-h2-client.js';
import { requestThenEnd } from './helpers/request-then-end.js';

const CLOCK = './build/libclock-test.so';
const PAUSE_MS = 4000;
const LIMIT_MS = 30_000;
const LARGE = 8_000_000; // more than the buffers of the system hold
// More than the credit that these clients give at first.
const H2_SIZE = 200_000;
const H3_SIZE = 20_000;

// GC stress is too slow for the time limits of the clients.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

if (!await neko.stat(CLOCK).catch(() => null)) {
    console.log(`no ${CLOCK}: skipped`);
    neko.exit(0);
}

const server = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'serve-fast-clock.js') ], {
    env: {
        ...neko.env,
        LD_PRELOAD: path.resolve(CLOCK),
        // ASAN would insist on being the first library.
        ASAN_OPTIONS: `${neko.env.ASAN_OPTIONS ?? ''}:verify_asan_link_order=0`,
    },
    stdout: 'pipe',
});

try {
    const { value } = await server.stdout.getReader().read();
    const [ port, tlsPort ] = new TextDecoder().decode(value).split(' ').map(Number);
    const clock = async () => Number(await (await fetch(`http://127.0.0.1:${port}/clock`)).text());
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const start = await clock();
    const paused = pause(PAUSE_MS);

    const get = (pathname, method = 'GET') => `${method} ${pathname} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n`;
    const length = answer => answer.length - answer.indexOf('\r\n\r\n') - 4;

    async function h1(first, rest = '') {
        const { readable, writable } = await (await neko.connect('tcp', '127.0.0.1', port)).opened;
        const writer = writable.getWriter();

        await writer.write(new TextEncoder().encode(first));
        await paused;

        const answer = new Response(readable).text();

        await writer.write(new TextEncoder().encode(rest));

        return answer;
    }

    const answers = [
        [ 'HTTP/1.1', LARGE, h1(`${get(`/now/${LARGE}`)}\r\n`).then(length) ],
        [ 'HTTP/1.1, answered later', LARGE, h1(`${get(`/later/${LARGE}`)}\r\n`).then(length) ],
        [ 'HTTP/1.1, answered before the end of the request', LARGE, h1(
            `${get(`/now/${LARGE}`, 'POST')}Transfer-Encoding: chunked\r\n\r\n3\r\none\r\n`, '0\r\n\r\n').then(length) ],
        [ 'HTTP/2', H2_SIZE, rawH2Request(tlsPort, 'GET', `/now/${H2_SIZE}`, [], { pause: PAUSE_MS })
            .then(body => body?.length) ],
        [ 'HTTP/3', H3_SIZE, requestOverH3(tlsPort, {
            request: { path: `/now/${H3_SIZE}` }, credit: { stream: [ 1000, H3_SIZE ], pause: PAUSE_MS },
        }).then(({ body }) => body?.length) ],
        // The same limit would end a stream that is silent.
        [ 'a silent stream', 'ab', fetch(`http://127.0.0.1:${port}/silent`).then(response => response.text()) ],
        // This one may be gone, so it does not get more time. It waits for longer, as a busy machine may take a
        // while until nothing more can be sent.
        [ 'a client that has ended its side', 'cut off', requestThenEnd(port, `${get(`/now/${LARGE}`)}\r\n`, {
            beforeRead: pause(2 * PAUSE_MS),
        }).then(answer => length(answer) < LARGE ? 'cut off' : 'whole') ],
    ];
    const results = Promise.all(answers.map(([ , , answer ]) => answer.catch(String)));

    await paused;

    if (await clock() - start < LIMIT_MS) {
        console.log('the clock is not fast, as in a static executable: skipped');
        server.kill();
        neko.exit(0);
    }

    assert.eq((await results).map((result, i) => `${answers[i][0]}: ${result}`).join('\n'),
        answers.map(([ name, expected ]) => `${name}: ${expected}`).join('\n'));
} finally {
    server.kill();
    await server.wait();
}
