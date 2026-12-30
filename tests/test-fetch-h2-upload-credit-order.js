// An upload over HTTP/2 needs credit for its stream and for the connection. It goes on once it
// has both, whichever comes last.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status, windowUpdate } from './helpers/scripted-h2-server.js';

const WINDOW = 65535; // what the client may send at first, on each stream and on the connection
const UPLOADS = 4;
const MORE = 30000;
const SIZE = WINDOW + 2 * MORE;

const { signal, done } = deadline(20000);

for (const last of [ 'stream', 'connection' ]) {
    const uploads = [];
    const sent = () => uploads.reduce((n, u) => n + u.bodyLen, 0);
    const server = await createScriptedH2Server({
        credit: false,
        onHeaders: req => uploads.push(req),
        onRequest: ({ conn, sid }) => conn.send(status(sid, 200), data(sid, 'ok')),
    });
    const until = async bytes => {
        while (sent() < bytes) {
            signal.throwIfAborted();
            await new Promise(r => setTimeout(r, 5));
        }

        // Nothing goes beyond the credit.
        await new Promise(r => setTimeout(r, 20));
        assert.eq(sent(), bytes, `${last} last`);
    };
    const forConnection = credit => uploads[0].conn.send(windowUpdate(0, credit));
    const forStreams = credit => uploads.forEach(({ conn, sid }) => conn.send(windowUpdate(sid, credit)));

    const body = new Uint8Array(SIZE);
    const answers = Promise.all(Array.from({ length: UPLOADS }, async () =>
        (await fetch(server.url, { method: 'POST', body, allowInsecure: true, signal })).text()));

    // The connection's credit is used up, and some of each stream's is left.
    await until(WINDOW);
    assert.eq(uploads.length, UPLOADS);

    // Now both are used up.
    forConnection((UPLOADS - 1) * WINDOW);
    await until(UPLOADS * WINDOW);

    for (let i = 1; i <= 2; i++) {
        const before = sent();

        if (last === 'stream') {
            forConnection(UPLOADS * MORE);
            await until(before);
            forStreams(MORE);
        } else {
            forStreams(MORE);
            await until(before);
            forConnection(UPLOADS * MORE);
        }

        await until(UPLOADS * (WINDOW + i * MORE));
    }

    assert.eq(await answers, Array(UPLOADS).fill('ok'));
    assert.eq(server.connections, 1);
    server.close();
}

done();
