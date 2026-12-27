import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// A module can be imported from a long URL, and has all of it as its import.meta.url.

const server = await createModuleServer(() => 'export default import.meta.url;');

try {
    // more than a path can have on Windows, on Linux, and what libwebsockets has for a request
    for (const length of [ 300, 5000, 20000 ]) {
        const target = `/x?q=${'a'.repeat(length - 8)}END`;
        const { lines, result } = await server.import(server.url + target.slice(1));

        assert.ok(lines[0] === `GET ${target} HTTP/1.1`, `the request for ${length} characters`);
        assert.eq(result.length, server.url.length - 1 + length, 'length of import.meta.url');
        assert.ok(result === server.url + target.slice(1), 'import.meta.url');
    }
} finally {
    server.close();
}
