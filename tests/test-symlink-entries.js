// Preloads, Workers, `neko serve` and `neko eval` follow symbolic links like `neko run` does.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'app/dep.js': 'export const name = "dep";',
    'app/tool.js': 'import { name } from "./dep.js"; console.log(name);',
    'app/worker.js': 'import { name } from "./dep.js"; self.postMessage(name);',
    'app/server.js': `import { name } from './dep.js';
        console.log(name);
        setTimeout(() => neko.exit(0));
        export default { fetch: () => new Response(name) };`,
    'bin/tool.js': { link: 'app/tool.js' },
    'bin/worker.js': { link: 'app/worker.js' },
    'bin/server.js': { link: 'app/server.js' },
    'empty.js': '',
    'start-worker.js': `const worker = new Worker('bin/worker.js');
        worker.onmessage = ({ data }) => { console.log(data); worker.terminate(); };`,
}, async dir => {
    for (const args of [
        [ '--preload', 'bin/tool.js', 'run', 'empty.js' ],
        [ 'run', 'start-worker.js' ],
        [ 'serve', '--port', '0', 'bin/server.js' ],
        [ 'eval', 'import("./bin/tool.js")' ],
    ]) {
        const { stdout, stderr } = await runProgram([ neko.exePath, ...args ], { cwd: dir });

        assert.eq(stdout.split('\n')[0], 'dep', `${args.join(' ')}: ${stderr}`);
    }
});
