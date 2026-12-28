// A character of a worker's script may start in one part of its Blob and end in
// another one, also when these parts are in Blobs of their own.
import assert from 'neko:assert';

const bytes = (...values) => Uint8Array.of(...values);

async function runWorker(blob) {
    const url = URL.createObjectURL(blob);
    const w = new Worker(url);
    const { promise, resolve, reject } = Promise.withResolvers();

    URL.revokeObjectURL(url);
    w.onmessage = ev => resolve(ev.data);
    w.onerror = ev => reject(ev.error);

    try {
        return await promise;
    } finally {
        w.terminate();
    }
}

const cases = {
    'ends in an inner Blob': [ [ bytes(0xe4), new Blob([ bytes(0xb8, 0xad) ]) ], '中' ],
    'starts in an inner Blob': [ [ new Blob([ bytes(0xe4, 0xb8) ]), bytes(0xad) ], '中' ],
    'is split between two inner Blobs': [ [ new Blob([ bytes(0xe4) ]), new Blob([ bytes(0xb8, 0xad) ]) ], '中' ],
    'is split over several levels': [
        [ bytes(0xf0), new Blob([ bytes(0x9f), new Blob([ bytes(0x90) ]), bytes(0xb1) ]) ],
        '🐱'
    ],
    'never ends': [ [ new Blob([ bytes(0xe4, 0xb8) ]), 'a' ], '\ufffda' ],
};

await Promise.all(Object.entries(cases).map(async ([ name, [ parts, expected ] ]) => {
    const blob = new Blob([ 'postMessage("', ...parts, '")' ]);

    assert.eq(await blob.text(), `postMessage("${expected}")`, `text() of a character that ${name}`);
    assert.eq(await runWorker(blob), expected, `script with a character that ${name}`);
}));
