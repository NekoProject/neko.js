// The Workers of an app use the import map of its app.json, like its main script.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


const exeName = navigator.userAgentData.platform === 'Windows' ? 'test.exe' : 'test';

await withFiles({
    'app/app.json': JSON.stringify({
        version: 0,
        main: 'src/main.js',
        imports: { pkg: './src/pkg.js' },
        scopes: { './src/legacy/': { pkg: './src/legacy-pkg.js' } },
    }),
    'app/src/pkg.js': 'export default \'imports\';',
    'app/src/legacy-pkg.js': 'export default \'scopes\';',
    'app/src/legacy/index.js': 'export { default } from \'pkg\';',
    'app/src/both.js': `
        import pkg from 'pkg';
        import legacy from './legacy/index.js';

        export default pkg + ' ' + legacy;
    `,
    'app/src/worker.js': 'import both from \'./both.js\'; postMessage(both); close();',
    'app/src/main.js': `
        import both from './both.js';

        console.log('main:', both);

        const worker = new Worker(\`\${import.meta.dirname}/worker.js\`);

        worker.onmessage = e => console.log('worker:', e.data);
        worker.onerror = e => console.log('worker:', e.message);
    `,
}, async dir => {
    const compiled = await runProgram([ neko.exePath, 'app', 'compile', exeName ], { cwd: dir });

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    const { status, stdout, stderr } = await runProgram(
        [ path.join(dir, exeName) ], { cwd: dir, env: { NEKO_HOME: path.join(dir, 'home') } });

    assert.eq(stdout, 'main: imports scopes\nworker: imports scopes', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
