// After a 101 the connection speaks another protocol. fetch never asks for one,
// so a server that sends it anyway fails the request.

import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

const { signal, done } = deadline(10000);
const server = await createScriptedH1Server(async conn => {
    await conn.head();
    await conn.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: other\r\n\r\nother protocol');
});

let error;

try {
    await fetch(server.url, { signal });
} catch (e) {
    error = e;
}

assert.ok(error instanceof TypeError, `rejected with a TypeError (${error})`);
assert.ok(error.message.includes('101'), error.message);

done();
server.close();
