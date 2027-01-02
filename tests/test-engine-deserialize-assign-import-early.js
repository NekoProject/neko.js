// Bytecode says which variables are imports, for an eval() that runs before they are initialized.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

const files = {
    // In another process, because the import would be of the module that compile() makes.
    'write.js': `
        import path from 'neko:path';

        const file = path.join(neko.cwd, 'module.js');
        const module = neko.engine.compile(await neko.readFile(file), file);

        await neko.writeFile('module.bin', neko.engine.serialize(module));
    `,
    'module.js': `
        import { late as imported } from './module.js';

        globalThis.errors = [ 'imported = 1', 'late = 1' ].map(code => {
            try {
                eval(code);
            } catch (e) {
                return e.name;
            }
        });

        export const late = 1;
    `,
};

await withFiles(files, async dir => {
    const { status, stderr } = await runProgram([ neko.exePath, 'run', 'write.js' ], { cwd: dir });

    assert.eq(status.exit_status, 0, stderr);

    const module = neko.engine.deserialize(await neko.readFile(path.join(dir, 'module.bin')));

    await neko.engine.evalBytecode(module);
    assert.deepEqual(globalThis.errors, [ 'TypeError', 'ReferenceError' ]);
});
