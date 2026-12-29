import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The type of a Blob response is parsed and serialized again, whether it comes from
// overrideMimeType() or from the Content-Type.

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const values = JSON.parse(decodeURIComponent(head.split(' ')[1].slice(1)));
        const headers = values.map(value => `Content-Type: ${value}\r\n`).join('');

        conn.write(`HTTP/1.1 200 OK\r\n${headers}Content-Length: 3\r\n\r\nabc`);
    }
});

async function load(contentTypes, override) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.onloadend = resolve;
    xhr.open('GET', new URL(encodeURIComponent(JSON.stringify(contentTypes)), server.url));
    xhr.responseType = 'blob';

    if (override !== undefined) {
        xhr.overrideMimeType(override);
    }

    xhr.send();
    await promise;

    return xhr.response.type;
}

const cases = [
    [ 'TEXT/Plain; Charset=UTF-8', 'text/plain;charset=utf-8' ],
    [ 'image/svg+xml;utf8', 'image/svg+xml' ],
    [ 'text/plain;x="a";y=b c', 'text/plain;x=a;y="b c"' ],
];

try {
    for (const [ type, expected ] of cases) {
        assert.eq(await load([ type ]), expected, `Content-Type: ${type}`);
        assert.eq(await load([ 'image/png' ], type), expected, `overrideMimeType(): ${type}`);
    }

    assert.eq(await load([ 'text/plain', 'image/png' ]), 'image/png', 'the last Content-Type');
    assert.eq(await load([ 'text/plain; x=a', 'bogus' ]), 'text/plain;x=a', 'the last valid Content-Type');
    assert.eq(await load([ 'text/plain;charset=gbk', 'text/plain' ]), 'text/plain;charset=gbk', 'charset taken over');
    assert.eq(await load([ 'text/plain;charset=gbk' ], 'text/plain'), 'text/plain', 'no charset for overrideMimeType()');
} finally {
    server.close();
}
