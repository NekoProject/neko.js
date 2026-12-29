// The import map does not apply to the path of a --preload module, as it does not to that of the program.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'preload.js': 'console.log(\'preload ran\');',
    'mapped.js': 'console.log(\'mapped file ran\');',
    'main.js': 'console.log(\'main ran\');',
}, async dir => {
    const preload = path.join(dir, 'preload.js');
    const maps = [
        { '/': './root/' },
        // No path starts with "/" on Windows.
        { [preload]: './mapped.js' },
    ];

    for (const imports of maps) {
        await neko.writeFile(path.join(dir, 'map.json'), JSON.stringify({ imports }));

        const { status, stdout, stderr } = await runProgram([
            neko.exePath, '--preload', preload, 'run', '--import-map', 'map.json', 'main.js'
        ], { cwd: dir });

        assert.eq(stdout, 'preload ran\nmain ran', stderr);
        assert.eq(status.exit_status, 0, stderr);
    }
});
