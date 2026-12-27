import assert from 'neko:assert';

// A port that is transferred by the handler of a message takes the messages after it along.
const { port1: sender, port2: moved } = new MessageChannel();
const { port1: outer1, port2: outer2 } = new MessageChannel();
const log = [];
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error(`timeout, got ${JSON.stringify(log)}`)), 10_000);

outer2.onmessage = ({ ports: [ port ] }) => {
    port.onmessage = ({ data }) => {
        log.push(`new ${data}`);

        if (data === 3) {
            port.close();
            resolve();
        }
    };
};

moved.onmessage = ({ data }) => {
    log.push(`old ${data}`);
    outer1.postMessage(null, [ moved ]);
};

for (const message of [ 1, 2, 3 ]) {
    sender.postMessage(message);
}

await promise;
clearTimeout(timer);
sender.close();
outer1.close();
outer2.close();

assert.eq(log, [ 'old 1', 'new 2', 'new 3' ]);
