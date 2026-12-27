import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A URL with a user name or password makes no Request, like in Node. The host is
// what is behind the '@'; the server here is what is before it, and hears nothing.

let connections = 0;
const server = await createScriptedH1Server(() => {
    connections++;
});
const { host } = new URL(server.url);

// Nothing listens there.
const unused = await createScriptedH1Server(() => {});
const { host: unusedHost } = new URL(unused.url);

unused.close();

try {
    for (const url of [
        `http://${host}@${unusedHost}/`,
        `https://${host}@${unusedHost}/`,
        `http://user@${host}/`,
        `http://:password@${host}/`,
        `http://user:password@${host}/`,
    ]) {
        const message = `Request cannot be constructed from a URL that includes credentials: ${url}`;

        for (const [ name, make ] of [
            [ 'new Request()', async () => new Request(url) ],
            [ 'fetch()', () => fetch(url) ],
        ]) {
            const error = await make().then(() => null, e => e);

            assert.ok(error instanceof TypeError, `${name} refuses ${url}: ${error}`);
            assert.eq(error.message, message, name);
        }
    }

    assert.eq(new Request(`http://@${host}/`).url, server.url, 'empty ones are none');
    assert.eq(connections, 0, 'no connection was made');
} finally {
    server.close();
}
