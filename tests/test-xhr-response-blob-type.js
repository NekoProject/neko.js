import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The type of a Blob response: overrideMimeType(), else the Content-Type, else text/xml.
// https://xhr.spec.whatwg.org/#final-mime-type

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const type = decodeURIComponent(head.split(' ')[1].slice(1));
        const header = type === 'none' ? '' : `Content-Type: ${type}\r\n`;

        conn.write(`HTTP/1.1 200 OK\r\n${header}Content-Length: 3\r\n\r\nabc`);
    }
});

async function load(xhr, contentType) {
    const { promise, resolve } = Promise.withResolvers();

    xhr.onloadend = resolve;
    xhr.open('GET', new URL(encodeURIComponent(contentType), server.url));
    xhr.responseType = 'blob';
    xhr.send();
    await promise;

    assert.eq(await xhr.response.text(), 'abc', `${contentType}: content`);

    return xhr.response.type;
}

try {
    const xhr = new XMLHttpRequest();

    assert.eq(await load(xhr, 'image/png'), 'image/png', 'Content-Type');
    assert.eq(await load(xhr, 'text/plain;charset=UTF-8'), 'text/plain;charset=utf-8', 'with a parameter');
    assert.eq(await load(xhr, 'none'), 'text/xml', 'without a Content-Type');
    assert.eq(await load(xhr, ''), 'text/xml', 'with an empty Content-Type');

    const overridden = new XMLHttpRequest();

    overridden.overrideMimeType('application/json');
    assert.eq(await load(overridden, 'image/png'), 'application/json', 'overrideMimeType()');
    assert.eq(await load(overridden, 'none'), 'application/json', 'overrideMimeType() still applies after open()');
    assert.eq(overridden.getResponseHeader('content-type'), null, 'the header is unchanged');
} finally {
    server.close();
}
