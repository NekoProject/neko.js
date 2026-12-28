// abort() drops the part of the response that has arrived, before the abort event.
import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const server = await createScriptedH1Server(async conn => {
    await conn.head();
    conn.write('HTTP/1.1 200 OK\r\nX-Marker: yes\r\nContent-Length: 100\r\n\r\npartial');
});

const { promise, resolve } = Promise.withResolvers();
const seen = [];
const xhr = new XMLHttpRequest();

function see(when) {
    seen.push([
        when, xhr.status, xhr.statusText, xhr.responseText, xhr.response, xhr.getResponseHeader('X-Marker'), xhr.responseURL,
    ]);
}

xhr.onabort = () => see('abort');
xhr.onloadend = () => see('loadend');

xhr.onprogress = () => {
    see('progress');
    xhr.abort();
    see('after abort()');
    resolve();
};

try {
    xhr.open('GET', server.url);
    xhr.send();
    await promise;

    assert.deepEqual(seen, [
        [ 'progress', 200, 'OK', 'partial', 'partial', 'yes', server.url ],
        ...[ 'abort', 'loadend', 'after abort()' ].map(when => [ when, 0, '', '', '', null, '' ]),
    ]);
} finally {
    server.close();
}
