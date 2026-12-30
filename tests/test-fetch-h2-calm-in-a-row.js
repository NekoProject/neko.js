// Node's HTTP/2 server ends the connection, with all requests on it, when it resets more than
// 100 of them in a row with ENHANCE_YOUR_CALM. fetch() does not let it come to that, however
// many requests a program makes at once.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, rstStream, status } from './helpers/scripted-h2-server.js';

const CAPACITY = 10;
const REQUESTS = 400;

const { signal, done } = deadline(15000);

for (const delay of [ 1, 50 ]) {
    let open = 0;
    let inARow = 0;
    const resets = [];
    const takeResets = () => resets.splice(0);
    const server = await createScriptedH2Server({
        onRequest({ conn, sid }) {
            if (open === CAPACITY) {
                if (++inARow > 101) {
                    conn.close();
                }

                resets.push(...rstStream(sid, ENHANCE_YOUR_CALM));
                setTimeout(() => conn.send(new Uint8Array(takeResets())), 20);

                return;
            }

            open++;
            inARow = 0;
            setTimeout(() => {
                open--;
                conn.send(status(sid, 200), data(sid, 'ok'));
            }, delay);
        },
        // Node sends the answer to a PING ahead of the resets of the streams before it.
        onPing: takeResets,
    });
    const request = async () => (await fetch(server.url, { allowInsecure: true, signal })).text();

    assert.eq(await Promise.all(Array.from({ length: REQUESTS }, request)), Array(REQUESTS).fill('ok'));
    assert.eq(server.connections, 1);
    server.close();
}

done();
