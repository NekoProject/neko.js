// A request that fails after a part of the response has arrived shows nothing of it,
// from the readystatechange to DONE on.
import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

let arrived, gone;

const server = await createScriptedH1Server(async conn => {
    const path = (await conn.head()).split(' ')[1];
    const encoding = path === '/not-gzip' ? 'Content-Encoding: gzip\r\n' : '';

    // The chunks arrive together, so the second is there when the first cannot be decoded.
    conn.write(`HTTP/1.1 200 OK\r\nX-Marker: yes\r\n${encoding}Transfer-Encoding: chunked\r\n\r\n` +
        '3\r\none\r\n3\r\ntwo\r\n');

    if (path === '/closed') {
        await arrived.promise;
        conn.close();
    } else {
        await conn.head();
    }

    gone.resolve();
});

function checkNoResponse(xhr, name) {
    assert.eq(xhr.status, 0, `${name}: status`);
    assert.eq(xhr.statusText, '', `${name}: statusText`);
    assert.eq(xhr.responseURL, '', `${name}: responseURL`);
    assert.eq(xhr.getResponseHeader('X-Marker'), null, `${name}: X-Marker`);
    assert.eq(xhr.responseText, '', `${name}: responseText`);

    for (const [ type, response ] of [ [ 'arraybuffer', null ], [ 'blob', null ], [ 'json', null ], [ '', '' ] ]) {
        xhr.responseType = type;
        assert.eq(xhr.response, response, `${name}: response of type '${type}'`);
    }
}

const cases = [
    { path: 'open', timeout: 1000, event: 'timeout', before: 'onetwo' },
    { path: 'closed', timeout: 0, event: 'error', before: 'onetwo' },
    { path: 'not-gzip', timeout: 0, event: 'error', before: '' },
];

try {
    for (const { path, timeout, event, before } of cases) {
        const { promise, resolve } = Promise.withResolvers();
        const events = [];
        const xhr = new XMLHttpRequest();
        let text = '';

        arrived = Promise.withResolvers();
        gone = Promise.withResolvers();

        for (const type of [ 'readystatechange', 'progress', 'load', 'error', 'timeout', 'abort', 'loadend' ]) {
            xhr.addEventListener(type, () => {
                if (xhr.readyState === xhr.DONE) {
                    events.push(type);
                    checkNoResponse(xhr, `${path}: ${type}`);
                } else if (xhr.readyState === xhr.LOADING) {
                    text = xhr.responseText;

                    if (text === before) {
                        arrived.resolve();
                    }
                }
            });
        }

        xhr.addEventListener('loadend', resolve);
        xhr.open('GET', server.url + path);
        xhr.timeout = timeout;
        xhr.send();
        await promise;

        // Once the connection is closed, nothing can follow.
        await gone.promise;

        assert.eq(text, before, `${path}: responseText before`);
        assert.eq(events, [ 'readystatechange', event, 'loadend' ], `${path}: events`);
        checkNoResponse(xhr, `${path}: later`);
    }
} finally {
    server.close();
}
