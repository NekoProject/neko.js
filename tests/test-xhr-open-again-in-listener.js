// A listener that calls open() gets nothing more from the request it was called for,
// whose data and events are still being delivered at that moment.
import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head());) {
        const path = head.split(' ')[1];

        // The chunks arrive together, so the second is delivered right after the first.
        conn.write(`HTTP/1.1 200 OK\r\nX-Path: ${path}\r\nTransfer-Encoding: chunked\r\n\r\n` +
            `3\r\none\r\n4\r\n${path}\r\n0\r\n\r\n`);
    }
});

const next = [ 'readystatechange 1', 'loadstart 1' ];
const response = [
    'readystatechange 2', 'readystatechange 3', 'progress 3', 'progress 3', 'readystatechange 4', 'load 4', 'loadend 4',
];

const cases = [
    { event: 'readystatechange', state: 2 },
    { event: 'readystatechange', state: 3 },
    { event: 'progress', state: 3 },
    { event: 'progress', state: 3, abort: true },
    { event: 'readystatechange', state: 4 },
    // As in browsers, load has its loadend after it even then.
    { event: 'load', state: 4, expected: [ ...next, 'loadend 1', ...response ] },
];

const { signal, done } = deadline(10000);
const failed = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

try {
    for (const { event, state, abort = false, expected = [ ...next, ...response ] } of cases) {
        const name = `${abort ? 'abort() and ' : ''}open() at ${event} ${state}`;
        const { promise, resolve } = Promise.withResolvers();
        const events = [];
        const xhr = new XMLHttpRequest();
        let again = false;

        for (const type of [ 'loadstart', 'readystatechange', 'progress', 'load', 'error', 'abort', 'loadend' ]) {
            xhr.addEventListener(type, () => {
                events.push(`${type} ${xhr.readyState}`);

                if (again) {
                    if (type === 'loadend' && xhr.readyState === xhr.DONE) {
                        resolve();
                    }
                } else if (type === event && xhr.readyState === state) {
                    again = true;

                    if (abort) {
                        xhr.abort();
                    }

                    events.length = 0;
                    xhr.open('GET', `${server.url}new`);
                    xhr.send();
                }
            });
        }

        xhr.open('GET', `${server.url}old`);
        xhr.send();
        await Promise.race([ promise, failed ]);

        assert.eq(events, expected, `${name}: events`);
        assert.eq(xhr.responseText, 'one/new', `${name}: responseText`);
        assert.eq(xhr.getResponseHeader('X-Path'), '/new', `${name}: X-Path`);
        assert.eq(xhr.responseURL, `${server.url}new`, `${name}: responseURL`);
    }
} finally {
    done();
    server.close();
}
