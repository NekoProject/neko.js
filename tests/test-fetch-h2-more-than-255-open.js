// More than 255 responses are open on one HTTP/2 connection, as with event streams, and some
// of them end. The others must stay, also when the server is silent for a while. lws counted
// them in 8 bits: with 256 left it took the connection for idle, and closed it 5 s later. An
// assertion ended a Debug build before that.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH2Server, data, status } from './helpers/scripted-h2-server.js';

const ENDED = neko.env.TJS_GC_STRESS ? 2 : 44;
const LEFT = neko.env.TJS_GC_STRESS ? 8 : 256; // with one more or less, it took 15 s
const RESPONSES = ENDED + LEFT;
const SILENT_MS = 7000;

const { signal, done } = deadline(25000);
const requests = [];
const server = await createScriptedH2Server({
    onRequest(req) {
        requests.push(req);
        req.conn.send(status(req.sid, 200));
    },
});
const end = (from, to) => requests.slice(from, to).forEach(({ conn, sid }) => conn.send(data(sid, 'ok')));

const responses = await Promise.all(Array.from({ length: RESPONSES },
    () => fetch(server.url, { allowInsecure: true, signal })));
const bodies = Promise.all(responses.map(r => r.text()));

end(0, ENDED);
await new Promise(resolve => setTimeout(resolve, SILENT_MS));
end(ENDED);

assert.eq(await bodies, Array(RESPONSES).fill('ok'));
assert.eq(server.connections, 1, 'connections');

done();
server.close();
