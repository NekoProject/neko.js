import assert from 'neko:assert';
import path from 'neko:path';

import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'app/once.js': 'globalThis.runs = (globalThis.runs ?? 0) + 1;',
    'app/relative.js': 'export const once = await import("./once.js");',
    'lib/once.js': { link: 'app/once.js' },
    'lib/again.js': { link: 'lib/once.js' },
    'lib/relative.js': { link: 'app/relative.js' },
    'link': { link: 'app' },
}, async dir => {
    const once = await import(path.join(dir, 'link', 'once.js'));

    for (const file of [ 'app/once.js', 'lib/once.js', 'lib/again.js' ]) {
        assert.ok(await import(path.join(dir, file)) === once, `${file} is the same module`);
    }

    const url = new URL(import.meta.url);

    url.pathname = path.join(dir, 'lib', 'once.js').replaceAll('\\', '/');
    assert.ok(await import(url.href) === once, 'also through a file: URL');

    const relative = await import(path.join(dir, 'lib', 'relative.js'));

    assert.ok(relative.once === once, 'relative imports start from the real file');
    assert.eq(globalThis.runs, 1, 'it ran once');
});
