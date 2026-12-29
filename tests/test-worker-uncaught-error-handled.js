import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, a worker goes on after an error that its own 'error' listener handles.
const code = `
    addEventListener('error', event => {
        event.preventDefault();
        postMessage('handled ' + event.message);
    });
    setTimeout(() => {
        setTimeout(() => postMessage('end'));
        queueMicrotask(() => { throw new Error('microtask'); });
        throw new Error('timer');
    });
`;
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const worker = new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(code)} ])));

    worker.onerror = () => console.log('error event');
    worker.onmessage = ({ data }) => {
        console.log(data);

        if (data === 'end') {
            worker.terminate();
        }
    };
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'handled timer\nhandled microtask\nend');
assert.eq(status.exit_status, 0);
