import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Which charset responseText is decoded with. TextDecoder only knows UTF-8, so the text
// doesn't show it: this one records the label it gets.
// https://xhr.spec.whatwg.org/#final-charset

const labels = [];

globalThis.TextDecoder = class extends TextDecoder {
    constructor(label) {
        super();
        labels.push(label);
    }
};

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const type = decodeURIComponent(head.split(' ')[1].slice(1));

        conn.write(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nContent-Length: 3\r\n\r\nabc`);
    }
});

async function charset(contentType, override) {
    const { promise, resolve } = Promise.withResolvers();
    const xhr = new XMLHttpRequest();

    xhr.onloadend = resolve;
    xhr.open('GET', new URL(encodeURIComponent(contentType), server.url));

    if (override !== undefined) {
        xhr.overrideMimeType(override);
    }

    xhr.send();
    await promise;

    labels.length = 0;
    assert.eq(xhr.responseText, 'abc', 'responseText');
    assert.eq(labels.length, 1, 'decoded once');

    return labels[0];
}

try {
    assert.eq(await charset('text/html;charset=gbk'), 'gbk', 'Content-Type');
    assert.eq(await charset('text/html;charset=gbk', 'text/plain;charset=Shift_JIS'), 'Shift_JIS', 'overrideMimeType()');
    assert.eq(await charset('text/html;charset=gbk', 'text/plain'), 'gbk', 'overrideMimeType() without a charset');
    assert.eq(await charset('text/html'), undefined, 'no charset');

    // The charset of an invalid type doesn't count.
    assert.eq(await charset('text/html;charset=gbk', 'bogus;charset=Shift_JIS'), 'gbk', 'invalid overrideMimeType()');
    assert.eq(await charset('bad;charset=gbk'), undefined, 'invalid Content-Type');
} finally {
    server.close();
}
