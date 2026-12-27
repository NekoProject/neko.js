import assert from 'neko:assert';
import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A status that is not a number of three digits makes no response, and an error of it,
// as in Node.

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        conn.write(`HTTP/1.1 ${head.split(' ')[1].slice(1)} Odd\r\nContent-Length: 4\r\n\r\nbody`);
    }
});
const { signal, done } = deadline(5000);

try {
    for (const status of [ 'abc', '000', '99', '1000' ]) {
        const url = new URL(status, server.url);
        const error = await fetch(url, { signal }).catch(e => e);

        assert.ok(error instanceof TypeError, `${status}: ${error}`);

        const xhr = new XMLHttpRequest();
        const event = await new Promise(resolve => {
            xhr.onload = xhr.onerror = resolve;
            xhr.open('GET', url);
            xhr.send();
        });

        assert.eq(event.type, 'error', `${status} with XMLHttpRequest`);
    }
} finally {
    done();
    server.close();
}
