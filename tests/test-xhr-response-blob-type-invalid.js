import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The type of a Blob response without a valid type: application/octet-stream after
// overrideMimeType(), else text/xml.
// https://xhr.spec.whatwg.org/#final-mime-type

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const type = decodeURIComponent(head.split(' ')[1].slice(1));

        conn.write(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nContent-Length: 3\r\n\r\nabc`);
    }
});

async function load(contentType, override) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.onloadend = resolve;
    xhr.open('GET', new URL(encodeURIComponent(contentType), server.url));
    xhr.responseType = 'blob';

    if (override !== undefined) {
        xhr.overrideMimeType(override);
    }

    xhr.send();
    await promise;

    return xhr.response.type;
}

try {
    for (const type of [ '', 'bogus', 'text/é' ]) {
        // Not the Content-Type, although that one is valid.
        assert.eq(await load('image/png', type), 'application/octet-stream', `overrideMimeType(): '${type}'`);
    }

    for (const type of [ 'bogus', '*/*' ]) {
        assert.eq(await load(type), 'text/xml', `Content-Type: ${type}`);
        assert.eq(await load(type, 'image/png'), 'image/png', `overrideMimeType() with Content-Type: ${type}`);
    }
} finally {
    server.close();
}
