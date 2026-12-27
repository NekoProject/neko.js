import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// The server a module is imported from is what is behind the '@' in its URL, not
// what is before it. It does not get the user name and password, and a redirect to
// a URL with others is not followed, as with fetch().

let location;

const server = await createModuleServer(target => target === '/redirect' ? { location } : 'export default "module";');
const { host } = new URL(server.url);

// Nothing listens there.
const unused = await createModuleServer(() => '');
const { host: unusedHost } = new URL(unused.url);

unused.close();

try {
    const refused = await server.import(`http://${host}@${unusedHost}/a`);

    assert.deepEqual(refused.lines, [], 'no request to what is before the @');
    assert.ok(refused.result.startsWith('ReferenceError: could not load'), refused.result);

    const { lines, heads, result } = await server.import(`http://user:password@${host}/a?b`);

    assert.eq(result, 'module');
    assert.deepEqual(lines, [ 'GET /a?b HTTP/1.1' ]);
    assert.ok(new RegExp(`^host: ${host}\r?$`, 'im').test(heads[0]), heads[0]);
    assert.ok(!/^authorization:/im.test(heads[0]), heads[0]);

    for (location of [ `http://${host}@${unusedHost}/a`, `http://user:password@${host}/a` ]) {
        const redirected = await server.import(`${server.url}redirect`);

        assert.deepEqual(redirected.lines, [ 'GET /redirect HTTP/1.1' ], `${location} is not requested`);
        assert.ok(redirected.result.startsWith('ReferenceError: could not load'), redirected.result);
    }

    // A relative Location has those of the URL the program named.
    location = '/a';

    const relative = await server.import(`http://user:password@${host}/redirect`);

    assert.eq(relative.result, 'module');
    assert.deepEqual(relative.lines, [ 'GET /redirect HTTP/1.1', 'GET /a HTTP/1.1' ]);

    location = `http://other:password@${host}/a`;
    assert.deepEqual((await server.import(`http://user:password@${host}/redirect`)).lines, [ 'GET /redirect HTTP/1.1' ]);
} finally {
    server.close();
}
