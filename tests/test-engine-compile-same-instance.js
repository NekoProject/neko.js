// What compiled code imports can import it again, however its name was written.

import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-XXXXXX'));
const code = new TextEncoder().encode('import \'./dep.js\'; globalThis.runs = (globalThis.runs ?? 0) + 1;');

try {
    for (const [ i, start ] of [ '', 'x/../', './', '/' ].entries()) {
        const sub = path.join(dir, String(i));

        await neko.makeDir(sub);
        await neko.writeFile(path.join(sub, 'main.js'), 'globalThis.fromFile = true;');
        await neko.writeFile(path.join(sub, 'dep.js'), 'import \'./main.js\';');
        await neko.engine.evalBytecode(neko.engine.compile(code, `${sub}/${start}main.js`));

        assert.eq(globalThis.runs, i + 1, `the code named ${start}main.js ran`);
        assert.eq(globalThis.fromFile, undefined, `${start}main.js was not loaded from the file`);
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
