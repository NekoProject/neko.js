import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Headers of a response that are empty, on one line or on one of several. ETag, Vary
// and Set-Cookie are headers that libwebsockets knows, X-Test is not.

const names = [ 'etag', 'vary', 'x-test' ];
const lines = {
    empty: [ '' ],
    first: [ '', 'b' ],
    last: [ 'a', '' ],
    both: [ '', '' ],
    middle: [ 'a', '', 'c' ],
};
const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const values = lines[head.split(' ')[1].slice(1)];

        conn.write([
            'HTTP/1.1 200 OK',
            'Content-Length: 2',
            ...[ ...names, 'set-cookie' ].flatMap(name => values.map(value => `${name}: ${value}`)),
        ].join('\r\n') + '\r\n\r\nok');
    }
});

try {
    for (const [ path, values ] of Object.entries(lines)) {
        const url = new URL(path, server.url);
        const { headers } = await fetch(url);
        const xhr = new XMLHttpRequest();

        await new Promise(resolve => {
            xhr.onloadend = resolve;
            xhr.open('GET', url);
            xhr.send();
        });

        for (const name of names) {
            assert.eq(headers.get(name), values.join(', '), `${path}: ${name}`);
            assert.eq(xhr.getResponseHeader(name), values.join(', '), `${path}: ${name} with XMLHttpRequest`);
        }

        assert.eq(headers.getSetCookie(), values, `${path}: set-cookie`);
        assert.eq(headers.get('x-absent'), null, `${path}: a header that is not there`);
        assert.eq(xhr.getResponseHeader('x-absent'), null, `${path}: the same with XMLHttpRequest`);
    }
} finally {
    server.close();
}
