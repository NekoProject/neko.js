// In a Worker too, the paths of an import map are relative to its file, also
// after the program has changed the current directory.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'map.json': JSON.stringify({
        imports: { pkg: './pkg.js' },
        scopes: { './legacy/': { pkg: './legacy-pkg.js' } },
    }),
    'pkg.js': 'export default \'imports\';',
    'legacy-pkg.js': 'export default \'scopes\';',
    'legacy/worker.js': 'import pkg from \'pkg\'; postMessage(pkg); close();',
    'main.js': `
        neko.chdir('..');

        const worker = new Worker(\`\${import.meta.dirname}/legacy/worker.js\`);

        worker.onmessage = e => console.log(e.data);
        worker.onerror = e => console.log(e.message);
    `,
}, async dir => {
    const { status, stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'main.js' ], { cwd: dir });

    assert.eq(stdout, 'scopes', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
