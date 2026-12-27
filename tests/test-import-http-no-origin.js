// Like fetch, an import over HTTP sends no Origin header, which is for a browser
// to send.

import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

const server = await createModuleServer(() => 'export default "ok";');

try {
    const { heads, result } = await server.import(server.url);

    assert.eq(result, 'ok');
    assert.ok(!/^origin:/im.test(heads[0]), heads[0]);
} finally {
    server.close();
}
