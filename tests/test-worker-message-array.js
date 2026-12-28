import assert from 'neko:assert';
import path from 'neko:path';

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));

try {
    worker.postMessage([ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ]);
    assert.eq(
        await promise,
        [ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ],
        'the array that the Worker sends back has the holes and the property'
    );
} finally {
    clearTimeout(timer);
    worker.terminate();
}
