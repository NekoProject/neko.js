// A target in an import map with a null byte is refused like such a specifier.
import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'map.json': JSON.stringify({ imports: { pkg: './x.js\0.png' } }),
    'x.js': 'export default 1;',
    'main.js': 'import(\'pkg\').then(() => console.log(\'loaded\'), e => console.log(`${e.name}: ${e.message}`));',
}, async dir => {
    const { stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'main.js' ], { cwd: dir });

    assert.eq(stdout, 'TypeError: module specifier must be a string without null bytes', stderr);
});
