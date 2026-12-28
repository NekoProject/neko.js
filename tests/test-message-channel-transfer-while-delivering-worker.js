import assert from 'neko:assert';
import path from 'neko:path';

// A port that is transferred to a Worker by the handler of a message takes the messages after it along.
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'message-port-worker.js'));
const { port1: sender, port2: moved } = new MessageChannel();
const log = [];
const { promise, resolve, reject } = Promise.withResolvers();
// Not a timing assertion: a Worker starts slowly under GC stress.
const timer = setTimeout(() => reject(new Error(`timeout, got ${JSON.stringify(log)}`)), 30_000);

worker.onerror = reject;

sender.onmessage = ({ data }) => {
    log.push(data);

    if (data === 'echo:4') {
        resolve();
    }
};

moved.onmessage = ({ data }) => {
    log.push(`main:${data}`);
    worker.postMessage(null, [ moved ]);
    sender.postMessage(4);
};

for (const message of [ 1, 2, 3 ]) {
    sender.postMessage(message);
}

await promise;
clearTimeout(timer);
sender.close();
worker.terminate();

assert.eq(log, [ 'main:1', 'echo:2', 'echo:3', 'echo:4' ]);
