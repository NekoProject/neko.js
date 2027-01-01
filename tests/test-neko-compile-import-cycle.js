// A standalone executable starts if one of its imports imports the program itself.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

const suffix = navigator.userAgentData.platform === 'Windows' ? '.exe' : '';

await withFiles({
    // The cycle has to come before other imports.
    'main.js': `
        import { getConfig } from './lib.js';
        import path from 'neko:path';
        import { name } from './last.js';

        export const config = path.posix.join('a', name);

        console.log('main', getConfig());
    `,
    'lib.js': `
        import { config } from './main.js';

        export const getConfig = () => config;

        console.log('lib');
    `,
    'last.js': `
        export const name = 'last';

        console.log('last');
    `,
}, async dir => {
    const exe = path.join(dir, `program${suffix}`);
    const compiled = await runProgram([ neko.exePath, 'compile', 'main.js', exe ], { cwd: dir });

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    for (const command of [ [ neko.exePath, 'run', 'main.js' ], [ exe ] ]) {
        const { status, stdout, stderr } = await runProgram(command, { cwd: dir });

        assert.eq(stdout, 'lib\nlast\nmain a/last', `${command}: ${stderr}`);
        assert.eq(status.exit_status, 0, `${command}: ${stderr}`);
    }
});
