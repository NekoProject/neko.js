import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, an error of a worker is an uncaught error of its parent if that has no
// 'error' listener. It is printed once, with its cause.
const codes = {
    'an exception': 'throw error;',
    'a rejection': 'Promise.reject(error);',
    'a listener': 'onmessage = () => { throw error; };',
};

await Promise.all(Object.entries(codes).map(async ([ name, code ]) => {
    const source = `const error = new Error('in the worker', { cause: new TypeError('the cause') }); ${code}`;
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
        const worker = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(source)} ])));

        worker.postMessage(1);
        setTimeout(() => {
            console.log('goes on');
            neko.exit(0);
        }, 5000);
    ` ]);

    assert.eq(stdout, '', name);
    assert.eq(stderr.match(/^.*Error: .*$/gm), [ 'Error: in the worker', 'Caused by: TypeError: the cause' ], name);
    assert.eq(status.exit_status, 1, name);
}));
