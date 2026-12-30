import assert from 'neko:assert';
import path from 'neko:path';

import { makeStreams, useStreams } from './helpers/transfer-streams.js';

// Both sides send streams of all kinds, and use those they get.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'transfer-streams-worker.js'));
const messages = [ Promise.withResolvers(), Promise.withResolvers() ];
let received = 0;

worker.onmessage = ({ data }) => messages[received++].resolve(data);

const { streams, written } = makeStreams('main');

worker.postMessage(streams, Object.values(streams));

const { used, streams: fromWorker } = await messages[0].promise;

assert.deepEqual(used, { read: [ 'main 1', 'main 2' ], transformed: [ 'main got c', 'main got d' ] });
assert.deepEqual(await written, [ 'a', 'b' ]);

assert.deepEqual(await useStreams(fromWorker), {
    read: [ 'worker 1', 'worker 2' ],
    transformed: [ 'worker got c', 'worker got d' ]
});
assert.deepEqual((await messages[1].promise).written, [ 'a', 'b' ]);

worker.terminate();
