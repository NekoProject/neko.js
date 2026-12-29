// A Worker uses the import map of --import-map, but not for the paths of the --preload modules.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'preload.js': 'console.log(\'preload ran\');',
    'mapped.js': 'console.log(\'mapped file ran\');',
    'worker.js': 'postMessage(\'worker ran\'); close();',
    'main.js': `
        const worker = new Worker('worker.js');

        worker.onmessage = e => console.log(e.data);
        worker.onerror = e => console.log(e.message);
    `,
}, async dir => {
    const preload = path.join(dir, 'preload.js');
    const imports = { '/': './root/', [preload]: './mapped.js' };

    await neko.writeFile(path.join(dir, 'map.json'), JSON.stringify({ imports }));

    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', preload, 'run', '--import-map', 'map.json', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'preload ran\npreload ran\nworker ran', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
