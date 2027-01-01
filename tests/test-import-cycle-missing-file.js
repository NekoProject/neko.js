// When a file of an import cycle can't be loaded, the files of the cycle that were already loaded can be
// imported again. That fails too, as they need the missing file.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'two/a.js': 'import "./b.js"; import "./missing.js";',
    'two/b.js': 'import "./a.js";',
    'four/a.js': 'import "./b.js"; import "./missing.js";',
    'four/b.js': 'import "./c.js";',
    'four/c.js': 'import "./d.js";',
    'four/d.js': 'import "./a.js";',
    // user.js is not in the cycle, but imports it.
    'user/a.js': 'import "./b.js"; import "./user.js"; import "./missing.js";',
    'user/b.js': 'import "./a.js";',
    'user/user.js': 'import "./b.js";',
}, async dir => {
    const failImport = async (...names) => {
        for (const name of names) {
            const error = await import(path.join(dir, name)).then(() => undefined, e => e);

            assert.ok(error instanceof ReferenceError, `${name}: ${error}`);
            assert.ok(error.message.includes('missing.js'), `${name}: ${error}`);
        }
    };

    await failImport('two/a.js', 'two/b.js', 'two/a.js', 'two/b.js');
    // The import of c.js loads the missing file again for all four. b.js has to notice that this failed, too.
    await failImport('four/a.js', 'four/c.js', 'four/b.js', 'four/d.js', 'four/a.js');
    await failImport('user/a.js', 'user/user.js', 'user/b.js', 'user/a.js');
});
