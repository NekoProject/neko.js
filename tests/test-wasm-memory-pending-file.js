// Files are read into the memory of a module, and written from it, on another thread. The
// memory can grow or lose its last reference in the meantime (NJS-312).

import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform === 'Windows') {
    // Needs a FIFO, to have a thread wait in read() and write().
    neko.exit(0);
}

const fifo = path.join(neko.tmpDir, `neko-wasm-memory-${neko.pid}.fifo`);

assert.eq((await neko.spawn([ 'mkfifo', fifo ]).wait()).exit_status, 0);

const file = await neko.open(fifo, 'r+');

await neko.remove(fifo);

const threadWaits = () => new Promise(resolve => setTimeout(resolve, 50));
const createOthers = () => Array.from({ length: 8 }, () => new WebAssembly.Memory({ initial: 16 }));

// Reading, and the memory grows.
{
    const memory = new WebAssembly.Memory({ initial: 16 });
    const next = createOthers();
    const reading = file.read(new Uint8Array(memory.buffer, 16, 8));

    await threadWaits();
    memory.grow(2000);
    await file.write(new Uint8Array([ 1, 2, 3 ]));
    assert.eq(await reading, 3);
    assert.deepEqual([ ...new Uint8Array(memory.buffer, 15, 5) ], [ 0, 1, 2, 3, 0 ], 'what was read is in the memory');
    assert.eq(next.length, 8);
}

// Reading twice, and nothing else has the memory any more. It has to wait for both.
{
    const readings = (() => {
        const memory = new WebAssembly.Memory({ initial: 16 });
        const promises = [ 16, 32 ].map(offset => file.read(new Uint8Array(memory.buffer, offset, 8)));

        memory.grow(0);

        return promises;
    })();
    const others = [];

    for (const done of [ Promise.race(readings), Promise.all(readings) ]) {
        await threadWaits();
        neko.engine.gc.run();
        others.push(...createOthers());
        await file.write(new Uint8Array([ 1, 2, 3 ]));
        await done;
    }

    assert.deepEqual(await Promise.all(readings), [ 3, 3 ]);

    for (const other of others) {
        assert.eq(new Uint8Array(other.buffer).indexOf(1), -1, 'no other memory has it');
    }
}

// Writing more than a FIFO holds, and the memory grows.
{
    const memory = new WebAssembly.Memory({ initial: 16 });

    new Uint8Array(memory.buffer).fill(0x41);

    const next = createOthers();
    const writing = file.write(new Uint8Array(memory.buffer));

    await threadWaits();
    memory.grow(2000);

    const chunk = new Uint8Array(65536);
    let received = 0;

    while (received < 16 * 65536) {
        const count = await file.read(chunk);

        received += count;
        assert.ok(chunk.subarray(0, count).every(byte => byte === 0x41), 'only the memory is written');
    }

    assert.eq(await writing, 16 * 65536);
    assert.eq(next.length, 8);
}

await file.close();
