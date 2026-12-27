import assert from 'neko:assert';

import { createModuleServer } from './helpers/http-modules.js';

// A relative specifier in a module that came over HTTP is relative to its URL, by the
// rules for URLs: a query is not part of the path, and .. does not leave the root.

const server = await createModuleServer(target => {
    const specifier = new URL(target, server.url).searchParams.get('import');

    return specifier ? `export { default } from '${specifier}';` : 'export default import.meta.url;';
});

try {
    for (const [ specifier, path ] of [
        [ './b.js', 'dir/sub/b.js' ],
        [ '../b.js', 'dir/b.js' ],
        [ '../../../../b.js', 'b.js' ],
    ]) {
        const { result } = await server.import(`${server.url}dir/sub/a.js?import=${specifier}`);

        assert.eq(result, server.url + path, specifier);
    }
} finally {
    server.close();
}
