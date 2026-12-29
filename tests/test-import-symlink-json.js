// Without a type attribute, the name of the real file decides whether it is JSON.

import assert from 'neko:assert';
import path from 'neko:path';

import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'data.json': '{ "name": "json" }',
    'code.js': 'export default { name: "js" };',
    'data.js': { link: 'data.json' },
    'code.json': { link: 'code.js' },
}, async dir => {
    assert.eq((await import(path.join(dir, 'data.js'))).default.name, 'json', 'a link to a JSON file');
    assert.eq((await import(path.join(dir, 'code.json'))).default.name, 'js', 'a link to a program');
});
