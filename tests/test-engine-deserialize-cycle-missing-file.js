// When deserialize() fails because of a missing import, files that import the module can still be
// imported. They then get the module from the disk.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'module.js': 'export const from = "disk";',
    'file.js': 'export { from } from "./module.js";',
    'missing.js': '',
    // In another process, because file.js would keep the module that compile() makes.
    'write.js': `
        import path from 'neko:path';

        const code = 'import "./file.js"; import "./missing.js"; export const from = "bytecode";';
        const module = neko.engine.compile(
            new TextEncoder().encode(code), path.join(import.meta.dirname, 'module.js')
        );

        await neko.writeFile('module.bin', neko.engine.serialize(module));
    `,
}, async dir => {
    const { status, stderr } = await runProgram([ neko.exePath, 'run', 'write.js' ], { cwd: dir });

    assert.eq(status.exit_status, 0, stderr);
    await neko.remove(path.join(dir, 'missing.js'));

    const bytes = await neko.readFile(path.join(dir, 'module.bin'));

    assert.throws(() => neko.engine.deserialize(bytes), ReferenceError);
    assert.eq((await import(path.join(dir, 'file.js'))).from, 'disk');
});
