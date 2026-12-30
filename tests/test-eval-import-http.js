// Code that a module from an HTTP server passes to eval() imports from that server.

import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

const server = await createModuleServer(target => target === '/dir/a.js'
    ? 'export default await eval("import(\'./b.js\')").then(m => m.default);'
    : 'export default import.meta.url;');

try {
    const { result } = await server.import(`${server.url}dir/a.js`);

    assert.eq(result, `${server.url}dir/b.js`);
} finally {
    server.close();
}
