// Bytecode from another process, which was compiled with a name that goes through a symbolic
// link: the files it imports can import it again.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'app/dep.js': 'import * as main from "./main.js"; export const getMain = () => main;',
    'app/main.js': 'console.log("main.js was loaded from the file");',
    'link': { link: 'app' },
    'code.js': `import { getMain } from './dep.js';
        globalThis.main = getMain();
        export const name = 'compiled';`,
    'write.js': `const code = await neko.readFile('code.js');
        const compiled = neko.engine.compile(code, import.meta.dirname + '/link/main.js');
        await neko.writeFile('bytecode', neko.engine.serialize(compiled));`,
    'read.js': `await neko.engine.evalBytecode(neko.engine.deserialize(await neko.readFile('bytecode')));
        console.log(main.name);`,
}, async dir => {
    const write = await runProgram([ neko.exePath, 'run', 'write.js' ], { cwd: dir });

    assert.eq(write.status.exit_status, 0, write.stderr);

    const read = await runProgram([ neko.exePath, 'run', 'read.js' ], { cwd: dir });

    assert.eq(read.stdout, 'compiled', read.stderr);
});
