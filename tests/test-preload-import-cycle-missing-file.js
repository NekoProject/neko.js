// A preload that catches the failed import of a cycle doesn't break a program or a Worker that is one of
// the files of the cycle: it fails with the same error.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';


await withFiles({
    'a.js': 'import "./b.js"; import "./missing.js";',
    'b.js': 'import "./a.js"; console.log("b.js ran");',
    'preload.js': 'await import("./a.js").catch(e => console.log("caught", e.name));',
    'worker.js': `
        const worker = new Worker('./b.js');

        worker.onerror = event => {
            event.preventDefault();
            console.log('error event', event.message.includes('missing.js'));
        };
    `,
}, async dir => {
    const run = name => runProgram([ neko.exePath, '--preload', './preload.js', 'run', name ], { cwd: dir });
    const [ program, worker ] = await Promise.all([ run('b.js'), run('worker.js') ]);

    assert.eq(program.status.exit_status, 1, program.stderr);
    assert.eq(program.status.term_signal, null);
    assert.eq(program.stdout, 'caught ReferenceError');
    assert.ok(/ReferenceError: could not load '.*missing\.js'/.test(program.stderr), program.stderr);

    assert.eq(worker.status.exit_status, 0, worker.stderr);
    assert.deepEqual(worker.stdout.split(/\r?\n/), [
        'caught ReferenceError', 'caught ReferenceError', 'error event true'
    ]);
});
