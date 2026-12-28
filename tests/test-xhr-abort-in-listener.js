// After abort() from a listener, no more data of the response is delivered, although it
// has been read already.
import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const gone = [];

const server = await createScriptedH1Server(async conn => {
    const { promise, resolve } = Promise.withResolvers();

    gone.push(promise);
    await conn.head();

    // The chunks arrive together, so the second is delivered right after the first.
    conn.write('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\none\r\n3\r\ntwo\r\n');
    await conn.head();
    resolve();
});

const cases = [
    { event: 'readystatechange', state: 2, body: null },
    { event: 'readystatechange', state: 3, body: null },
    { event: 'progress', state: 3, body: 'one' },
];

try {
    for (const { event, state, body } of cases) {
        const { promise, resolve } = Promise.withResolvers();
        const xhr = new XMLHttpRequest();
        const events = [];
        let aborted = false;

        for (const type of [ 'readystatechange', 'progress', 'load', 'error', 'abort', 'loadend' ]) {
            xhr.addEventListener(type, () => {
                if (aborted) {
                    events.push(type);
                } else if (type === event && xhr.readyState === state) {
                    aborted = true;
                    xhr.abort();
                    resolve();
                }
            });
        }

        xhr.open('GET', server.url);
        xhr.send();
        await promise;

        // Once the connection is closed, nothing can follow.
        await gone.at(-1);

        assert.eq(events, [ 'abort', 'loadend' ], `${event} ${state}: events`);
        assert.eq(xhr.responseText, body, `${event} ${state}: responseText`);
        assert.eq(xhr.readyState, xhr.UNSENT, `${event} ${state}: readyState`);
    }
} finally {
    server.close();
}
