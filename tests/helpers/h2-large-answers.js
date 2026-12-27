// An HTTP/2 server that prints its URL, and answers each request with 256 kB and a space, and
// how many DATA frames came so far for requests that had ended.

import { createScriptedH2Server, data, status } from './scripted-h2-server.js';

const CHUNK = 'x'.repeat(16000);

const server = await createScriptedH2Server({
    onRequest({ conn, sid }) {
        conn.send(status(sid, 200), ...Array.from({ length: 16 }, () => data(sid, CHUNK, false)),
            data(sid, ` ${server.dataAfterEnd}`));
    },
});

console.log(server.url);
