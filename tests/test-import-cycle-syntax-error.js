// The files of an import cycle can be imported again after one of their imports had a syntax error.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'a.js': 'import "./b.js"; import "./broken.js";',
    'b.js': 'import "./a.js";',
    'broken.js': ')',
}, async dir => {
    for (const name of [ 'a.js', 'b.js', 'a.js', 'b.js' ]) {
        const error = await import(path.join(dir, name)).then(() => undefined, e => e);

        assert.ok(error instanceof SyntaxError, `${name}: ${error}`);
    }
});
