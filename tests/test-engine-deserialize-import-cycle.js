// deserialize() gives a module that works if its imports import it, wherever they are in the list.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

const imports = {
    cycle: 'import { getName } from "./cycle.js";',
    longCycle: 'import { getName as getNameToo } from "./long-cycle.js";',
    self: 'import * as self from "./module.js";',
    builtin: 'import { basename } from "neko:path";',
    // Bytecode of a module with import attributes has a format of its own.
    text: 'import text from "./text.txt" with { type: "text" };',
};
const orders = [
    [ 'cycle', 'longCycle', 'self', 'builtin', 'text' ],
    [ 'self', 'longCycle', 'text', 'cycle', 'builtin' ],
    [ 'text', 'builtin', 'self', 'longCycle', 'cycle' ],
    [ 'longCycle', 'cycle', 'builtin', 'self' ],
];
const files = {
    // In another process, because cycle.js would keep the module that compile() makes.
    'write.js': `
        import path from 'neko:path';

        const file = path.join(neko.cwd, 'module.js');
        const module = neko.engine.compile(await neko.readFile(file), file);

        await neko.writeFile('module.bin', neko.engine.serialize(module));
    `,
};

orders.forEach((order, i) => {
    Object.assign(files, {
        [`${i}/module.js`]: `
            ${order.map(name => imports[name]).join('\n')}

            export const name = basename('dir/file');

            globalThis.seen = [ getName(), getNameToo(), self.name, ${order.includes('text') ? 'text' : '"text"'} ];
        `,
        [`${i}/cycle.js`]: 'import { name } from "./module.js"; export const getName = () => name;',
        [`${i}/long-cycle.js`]: 'export { getName } from "./between.js";',
        [`${i}/between.js`]: 'import { name } from "./module.js"; export const getName = () => name;',
        [`${i}/text.txt`]: 'text',
    });
});

await withFiles(files, async dir => {
    for (const i of orders.keys()) {
        const cwd = path.join(dir, String(i));
        const { status, stderr } = await runProgram([ neko.exePath, 'run', '../write.js' ], { cwd });

        assert.eq(status.exit_status, 0, stderr);

        const module = neko.engine.deserialize(await neko.readFile(path.join(cwd, 'module.bin')));

        delete globalThis.seen;
        await neko.engine.evalBytecode(module);
        assert.deepEqual(globalThis.seen, [ 'file', 'file', 'file', 'text' ], orders[i].join());
    }
});
