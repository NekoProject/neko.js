// When compile() fails because of a missing import, files that import the compiled code don't keep it.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'a.js': 'export const from = "disk";',
    'b.js': 'export { from } from "./a.js";',
}, async dir => {
    const code = new TextEncoder().encode('import "./b.js"; import "./missing.js"; export const from = "compile()";');

    assert.throws(() => neko.engine.compile(code, path.join(dir, 'a.js')), ReferenceError);
    assert.eq((await import(path.join(dir, 'b.js'))).from, 'disk');
});
