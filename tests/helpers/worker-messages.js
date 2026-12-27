/**
 * Starts a worker with the given code and posts 'm1', 'm2' and 'm3' to it right away,
 * and 'late' once it posts 'ready'. Returns what the worker had posted when 'late' came
 * back. In the worker, `sleep(ms)` waits.
 */
export async function workerMessages(code) {
    const url = URL.createObjectURL(new Blob([
        'const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));\n',
        code,
    ]));
    const worker = new Worker(url);
    const log = [];
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error(`timeout, got ${JSON.stringify(log)}`)), 10_000);

    worker.onerror = event => reject(event.error);
    worker.onmessage = ({ data }) => {
        log.push(data);

        if (data === 'ready') {
            worker.postMessage('late');
        } else if (data === 'late') {
            resolve();
        }
    };

    for (const message of [ 'm1', 'm2', 'm3' ]) {
        worker.postMessage(message);
    }

    try {
        await promise;
    } finally {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
    }

    return log;
}
