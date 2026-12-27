// A file whose name starts with 'tjs:' is not a builtin module, so it can't
// import the internal ones, as the program or as a Worker.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const attempt = 'import(\'tjs:internal/core\').then(() => \'loaded\', e => e.message)';
const files = {
    'tjs:main.js': `console.log(await ${attempt});`,
    'tjs:worker.js': `postMessage(await ${attempt});`,
    'tjs:/worker.js': `postMessage(await ${attempt});`,
};

for (const [ name, specifier ] of [ [ 'worker-file.js', 'tjs:worker.js' ], [ 'worker-dir.js', 'tjs://worker.js' ] ]) {
    files[name] = `
        const worker = new Worker('${specifier}');

        worker.onmessage = event => { console.log(event.data); worker.terminate(); };
        worker.onerror = event => { console.log(event.message); worker.terminate(); };
    `;
}

// Windows has no files with a colon in their name.
if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-reserved-name-XXXXXX'));

    try {
        await neko.makeDir(path.join(dir, 'tjs:'));

        for (const [ name, code ] of Object.entries(files)) {
            await neko.writeFile(path.join(dir, name), code);
        }

        for (const name of [ 'tjs:main.js', 'worker-file.js', 'worker-dir.js' ]) {
            const { stdout, stderr } = await runProgram([ neko.exePath, 'run', name ], { cwd: dir });

            assert.eq(stdout, 'module \'tjs:internal/core\' is not exposed to user code', `${name}: ${stderr}`);
        }
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
