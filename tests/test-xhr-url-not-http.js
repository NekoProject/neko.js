import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A URL that is not an HTTP one fails with an error event. It must not be taken for
// one: the path of 'x:a b://host/a b' keeps its spaces.

let connections = 0;

const server = await createScriptedH1Server(conn => {
    connections++;
    conn.close();
});
const { host } = new URL(server.url);

function send(url, afterSend) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();
    const events = [];

    for (const type of [ 'abort', 'error', 'load', 'timeout' ]) {
        xhr.addEventListener(type, () => events.push(type));
    }

    xhr.onloadend = () => setTimeout(() => resolve(events.join()), 0);
    xhr.open('POST', url);
    xhr.send('data');
    assert.eq(events.length, 0, 'nothing happens within send()');
    afterSend?.(xhr);

    return promise;
}

try {
    for (const url of [ `ftp://${host}/a`, `x:a b://${host}/a b HTTP/1.1` ]) {
        assert.eq(await send(url), 'error', url);
        assert.eq(await send(url, xhr => xhr.abort()), 'abort', `${url}: aborted`);
    }

    assert.eq(connections, 0, 'no request');
} finally {
    server.close();
}
