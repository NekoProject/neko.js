// The name of a module is a JS string, which can't hold the real path of every file.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

// Other systems don't have such file names.
if (navigator.userAgentData.platform === 'Linux') {
    await withTree({ 'main.js': 'import "./link/dep.js";' }, async dir => {
        const script = `d=$(printf 'caf\\351') && mkdir "$d" && ln -s "$d" link &&
            echo 'console.log("dep")' >"$d/dep.js" && "$0" run main.js; rm -r "$d"`;
        const { stdout, stderr } = await runProgram([ 'sh', '-c', script, neko.exePath ], { cwd: dir });

        assert.eq(stdout, 'dep', stderr);
    });
}
