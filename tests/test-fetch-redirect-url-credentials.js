import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A redirect to a URL with a user name in it is not followed, to whatever server.
// It must not take Authorization to what is before the '@', which is no host.

const seen = [];

async function startServer(name, answer) {
    return await createScriptedH1Server(async conn => {
        let head;

        while ((head = await conn.head()) !== undefined) {
            seen.push(`${name} ${head.split(' ')[1]}`);
            await conn.write(answer());
        }
    });
}

let location;
const other = await startServer('other', () => 'HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n');
const server = await startServer('server',
    () => `HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`);
const { host } = new URL(server.url);
const { host: otherHost } = new URL(other.url);
const init = { headers: { Authorization: 'secret' } };

try {
    for (location of [
        `http://${otherHost}@${host}/a`,
        `//${otherHost}@${host}/a`,
        `http://user:password@${host}/a`,
        `http://user@${otherHost}/a`,
    ]) {
        seen.length = 0;

        const error = await fetch(server.url, init).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${location}: ${error}`);
        assert.ok(error.message.includes('redirected to a URL that includes credentials'), error.message);
        assert.deepEqual(seen, [ 'server /' ], `${location} is not requested`);
    }

    const response = await fetch(server.url, { ...init, redirect: 'manual' });

    assert.eq(response.status, 302, 'with redirect: "manual" the response is the caller\'s');
    assert.eq(response.headers.get('location'), location);
} finally {
    server.close();
    other.close();
}
