// When the server has reset 100 requests in a row with ENHANCE_YOUR_CALM, those that wait go
// on another connection: a few more resets could end this one, with the responses still on it.
// The other one starts with few requests at once.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, ENHANCE_YOUR_CALM, rstStream, status } from './helpers/scripted-h2-server.js';

const REQUESTS = 150;

const { signal, done } = deadline(10000);
let first;
let resets = 0;
let open = 0;
let most = 0;
const server = await createScriptedH2Server({
    onRequest({ n, conn, sid }) {
        if (n === 1) {
            first = { conn, sid };
            conn.send(status(sid, 200), data(sid, 'open', false));
        } else if (conn.id === 1) {
            resets++;
            conn.send(rstStream(sid, ENHANCE_YOUR_CALM));
        } else {
            most = Math.max(most, ++open);
            setTimeout(() => {
                open--;
                conn.send(status(sid, 200), data(sid, 'ok'));
            }, 5);
        }
    },
});
const request = () => fetch(server.url, { allowInsecure: true, signal });
const response = await request();

assert.eq(await Promise.all(Array.from({ length: REQUESTS }, async () => (await request()).text())),
    Array(REQUESTS).fill('ok'));
assert.eq(server.connections, 2);
assert.eq(resets, 100);
assert.ok(most < 50, `${most} requests at once on the second connection`);

// the first connection still has its response
first.conn.send(data(first.sid, ' and done'));
assert.eq(await response.text(), 'open and done');

done();
server.close();
