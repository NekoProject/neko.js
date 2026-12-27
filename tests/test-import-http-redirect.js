import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// A module can be redirected, to any host. The Location is sent the way the URL class
// writes it, without the fragment.

let location;

const server = await createModuleServer(target => target === '/dir/start' ? { location } : 'export default "ok";');

try {
    for (const [ value, sent ] of [
        [ 'a', '/dir/a' ],
        [ '/a?b#c', '/a?b' ],
        [ `${server.url.replace('127.0.0.1', 'localhost')}a`, '/a' ],
        [ '/a b HTTP/1.1', '/a%20b%20HTTP/1.1' ],
        [ `${server.url}a b HTTP/1.1`, '/a%20b%20HTTP/1.1' ],
    ]) {
        location = value;

        const { lines, result } = await server.import(`${server.url}dir/start`);

        assert.eq(lines, [ 'GET /dir/start HTTP/1.1', `GET ${sent} HTTP/1.1` ], `${value}: requests`);
        assert.eq(result, 'ok', `${value}: the module`);
    }
} finally {
    server.close();
}
