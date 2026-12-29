import assert from 'neko:assert';
import { nestedBlob, PADDING } from './helpers/nested-blob.js';
import { readByob } from './helpers/read-byob.js';

// The content of a Blob that contains a Blob, which contains a Blob, and so on.

// Too many objects for a build that collects garbage before it allocates one.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const DEPTH = 80;
const padding = ' '.repeat(DEPTH * PADDING);

// A program that appends to a Blob piece by piece.
let appended = new Blob([ 'é' ]);

for (let i = 0; i < 1000; i++) {
    appended = new Blob([ appended, String(i % 10) ]);
}

const blobs = {
    'appended pieces': [ appended, `é${'0123456789'.repeat(100)}` ],
    'nested at the start': [ nestedBlob('é', DEPTH), `é${padding}` ],
    'nested at the end': [ nestedBlob('é', DEPTH, { before: true }), `${padding}é` ],
};

for (const [ name, [ blob, expected ] ] of Object.entries(blobs)) {
    const bytes = new TextEncoder().encode(expected);

    assert.eq(blob.size, bytes.length, `${name}: size`);
    assert.eq(await blob.text(), expected, `${name}: text()`);
    assert.eq(await blob.bytes(), bytes, `${name}: bytes()`);
    assert.eq(new Uint8Array(await blob.arrayBuffer()), bytes, `${name}: arrayBuffer()`);
    assert.eq(await new Response(blob).text(), expected, `${name}: Response`);
    assert.eq(await readByob(blob.stream(), 1000), expected, `${name}: a BYOB reader`);

    const reader = blob.stream().getReader();

    assert.eq((await reader.read()).done, false, `${name}: a chunk`);
    await reader.cancel();
    assert.eq((await reader.read()).done, true, `${name}: cancel()`);
}
