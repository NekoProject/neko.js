import assert from 'neko:assert';
import path from 'neko:path';

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));

try {
    worker.postMessage({
        get a() {
            return {
                get b() {
                    return 1;
                }
            };
        }
    });
    assert.eq(await promise, { a: { b: 1 } }, 'the Worker gets the values and sends them back');

    let terminated = false;

    worker.postMessage([ {
        get k() {
            worker.terminate();
            terminated = true;

            return 1;
        }
    }, 2 ]);
    assert.ok(terminated, 'a getter can terminate the Worker');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
