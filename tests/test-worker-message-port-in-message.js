import assert from 'neko:assert';
import path from 'neko:path';

// Ports that are both in the message and in the transfer list, sent to a Worker and
// from a Worker.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'port-in-message-worker.js'));
const { port1, port2 } = new MessageChannel();

function nextMessage(target) {
    return new Promise((resolve, reject) => {
        // Not a timing assertion: a Worker starts slowly under GC stress.
        const timer = setTimeout(() => reject(new Error('timeout')), 30000);

        target.onmessage = e => {
            clearTimeout(timer);
            resolve(e);
        };
    });
}

async function ask(port) {
    const answer = nextMessage(port);

    port.postMessage('ping');

    return (await answer).data;
}

const received = nextMessage(worker);

worker.postMessage({ p: port2 }, [ port2 ]);

const { data, ports } = await received;

assert.ok(data.same, 'the worker finds the port in the message and in event.ports');
assert.ok(data.own === ports[0], 'and so does this side');
assert.eq(await ask(port1), 'worker: ping', 'the port sent to the worker works');
assert.eq(await ask(data.own), 'worker\'s own: ping', 'the port sent by the worker works');

port1.close();
data.own.close();
worker.terminate();
