import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// localhost is ::1 and 127.0.0.1, in an order that is up to the system, and the server
// is only on the latter.

const server = await createModuleServer(() => 'export default "ok";');

try {
    assert.eq((await server.import(server.url.replace('127.0.0.1', 'localhost'))).result, 'ok');
} finally {
    server.close();
}
