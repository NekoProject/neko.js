import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// A line break in the URL of a module can't add headers to the request, whether the
// program or a module from the server names it. The module goes by the URL as the
// URL class writes it.

const evil = 'x HTTP/1.1\r\nInjected: yes\r\nX: ';
const server = await createModuleServer(target => target === '/dir/relative.js'
    ? `export { default } from ${JSON.stringify(`./${evil}`)};`
    : 'export default import.meta.url;');

try {
    const direct = await server.import(server.url + evil);

    assert.eq(direct.lines, [ 'GET /x%20HTTP/1.1Injected:%20yesX: HTTP/1.1' ], 'import(url)');
    assert.eq(direct.result, `${server.url}x%20HTTP/1.1Injected:%20yesX:`, 'import.meta.url');

    const relative = await server.import(`${server.url}dir/relative.js`);

    assert.eq(relative.lines[1], 'GET /dir/x%20HTTP/1.1Injected:%20yesX: HTTP/1.1', 'relative to a module');

    for (const head of [ ...direct.heads, ...relative.heads ]) {
        assert.ok(!head.includes('\r\nInjected'), 'no other header');
    }
} finally {
    server.close();
}
