// When deserialize() fails after it has loaded a file that imports the module, the file can still be
// imported. It then gets the module from the disk.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'module.js': 'export const from = "disk";',
    'file.js': 'export { from } from "./module.js";',
    // In another process, because file.js would keep the module that compile() makes.
    'write.js': `
        import path from 'neko:path';

        const code = new TextEncoder().encode('import "./file.js"; export const from = "bytecode";');
        const module = neko.engine.compile(code, path.join(import.meta.dirname, 'module.js'));

        await neko.writeFile('module.bin', neko.engine.serialize(module));
    `,
}, async dir => {
    const { status, stderr } = await runProgram([ neko.exePath, 'run', 'write.js' ], { cwd: dir });

    assert.eq(status.exit_status, 0, stderr);

    // The names of the imports come first, and file.js is loaded before the rest is read.
    const bytes = (await neko.readFile(path.join(dir, 'module.bin'))).slice(0, -3);

    // QuickJS doesn't compare a checksum with all bits set.
    bytes.fill(0xff, 1, 5);

    assert.throws(() => neko.engine.deserialize(bytes), { message: 'read after the end of the buffer' });
    assert.eq((await import(path.join(dir, 'file.js'))).from, 'disk');
});
