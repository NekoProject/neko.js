import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// The import of a module fails if it is redirected without an end, or to a URL that is
// not a valid HTTP one.

let location;

const server = await createModuleServer(() => ({ location }));
const { host } = new URL(server.url);

try {
    for (const [ value, requests ] of [
        [ '/again', 21 ],
        [ `ftp://${host}/a`, 1 ],
        [ `x:a b://${host}/a b HTTP/1.1`, 1 ],
        [ 'http://a b/', 1 ],
    ]) {
        location = value;

        const { lines, result } = await server.import(`${server.url}start`);

        assert.eq(lines.length, requests, `${value}: requests`);
        assert.ok(result.startsWith('ReferenceError: could not load'), `${value}: ${result}`);
    }
} finally {
    server.close();
}
