import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// The path of the URL decides whether a module without a type attribute is JSON. What
// comes after it does not: a.js?config=b.json is a script.

const server = await createModuleServer(target => {
    const { pathname } = new URL(target, server.url);

    return pathname.endsWith('.json') ? '"json"' : 'export default "js";';
});

try {
    for (const [ target, expected ] of [
        [ 'data.json', 'json' ],
        [ 'data.json?v=1', 'json' ],
        [ 'data.json#v1', 'json' ],
        [ 'a.js?config=b.json', 'js' ],
        [ 'a.js#b.json', 'js' ],
        [ 'a.json.js', 'js' ],
    ]) {
        const { result } = await server.import(server.url + target);

        assert.eq(result, expected, target);
    }
} finally {
    server.close();
}
