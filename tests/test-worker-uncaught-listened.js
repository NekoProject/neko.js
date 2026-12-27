import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// With an 'error' listener it is up to the parent, so nothing is printed.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const worker = new Worker(URL.createObjectURL(new Blob([ 'throw new Error("in the worker")' ])));

    worker.onerror = event => console.log('error event: ' + event.message);
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'error event: in the worker');
assert.eq(status.exit_status, 0);
