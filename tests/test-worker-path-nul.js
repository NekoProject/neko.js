// The file before the null byte is another one than the program asked for. As in Node.js, this
// is an 'error' event, like a file that is missing.
import assert from 'neko:assert';

import { withFiles } from './helpers/with-files.js';

await withFiles({ 'worker.js': 'postMessage(\'started\');' }, async dir => {
    for (const specifier of [ `${dir}/worker.js\0.png`, `file://${dir}/worker.js\0.png`, `${dir}/é\0` ]) {
        const worker = new Worker(specifier);
        const { promise, resolve, reject } = Promise.withResolvers();

        worker.onerror = e => resolve(e.error);
        worker.onmessage = e => reject(new Error(e.data));

        try {
            const error = await promise;

            assert.eq(error.name, 'TypeError', error.message);
            assert.ok(error.message.includes('null byte'), error.message);
        } finally {
            worker.terminate();
        }
    }
});
