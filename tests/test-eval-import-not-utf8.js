// The name of a module can't hold every directory that `neko eval` can be started in.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

// Other systems don't have such directory names.
if (navigator.userAgentData.platform === 'Linux') {
    await withTree({ 'dep.js': 'console.log("dep");' }, async dir => {
        const script = `d=$(printf 'caf\\351') && mkdir "$d" && cp dep.js "$d" &&
            (cd "$d" && "$0" eval 'import("./dep.js")'); rm -r "$d"`;
        const { stdout, stderr } = await runProgram([ 'sh', '-c', script, neko.exePath ], { cwd: dir });

        assert.eq(stdout, 'dep', stderr);
    });
}
