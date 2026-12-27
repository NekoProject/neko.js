import assert from 'neko:assert';
import { deadline } from './helpers/deadline.js';
import { readByob } from './helpers/read-byob.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The body that fetch() gets can be read into a buffer of the caller. A read that waits
// ends with the body, when it is cancelled, when the connection is lost and on an abort.

const chunk = text => `${text.length.toString(16)}\r\n${text}\r\n`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];

        await conn.write(`HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n${chunk('hello')}`);

        if (path === '/pieces') {
            await sleep(20);
            await conn.write(chunk(' world'));
            await sleep(20);
            await conn.write('0\r\n\r\n');
        } else if (path === '/lost') {
            await sleep(20);
            conn.close();
        }
    }
});
const { signal, done } = deadline(5000);
const get = (path, init) => fetch(new URL(path, server.url), { signal, ...init });

async function waitingReader(path, init) {
    const reader = (await get(path, init)).body.getReader({ mode: 'byob' });

    assert.eq((await reader.read(new Uint8Array(10))).value.length, 5, `${path}: what there is`);

    return reader;
}

try {
    assert.eq(await readByob((await get('/pieces')).body, 4), 'hello world', 'to the end');

    const reader = await waitingReader('/open');
    const read = reader.read(new Uint8Array(10));

    await reader.cancel();
    assert.eq((await read).done, true, 'cancelled');

    const lost = await (await waitingReader('/lost')).read(new Uint8Array(10)).catch(e => e);

    assert.ok(lost instanceof TypeError, `lost: ${lost}`);

    const controller = new AbortController();
    const aborted = await waitingReader('/open', { signal: controller.signal });

    setTimeout(() => controller.abort('enough'), 20);
    assert.eq(await aborted.read(new Uint8Array(10)).catch(e => e), 'enough', 'aborted');
} finally {
    done();
    server.close();
}
