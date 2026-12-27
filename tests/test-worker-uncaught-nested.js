import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// It goes up until something listens for it, and ends the workers on the way.
const inner = 'throw new Error("in the inner worker");';
const outer = `new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(inner)} ])));
    setTimeout(() => postMessage('goes on'), 1000);`;
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(outer)} ]))).onmessage = ({ data }) => console.log(data);
` ]);

assert.eq(stdout, '');
assert.eq(stderr.match(/^.*Error: .*$/gm), [ 'Error: in the inner worker' ]);
assert.eq(status.exit_status, 1);
