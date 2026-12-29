// A memory reserves the addresses for its maximum size. With a limit on the address space it
// gets fewer, and can't grow as far. That doesn't change its maximum (NJS-312).

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// Only Linux enforces the limit. ASAN itself needs more addresses than that.
if (navigator.userAgentData.platform === 'Linux' && !neko.env.ASAN_OPTIONS) {
    // Less than the 4 GiB that 65536 pages take.
    const { status, stdout, stderr } = await runProgram([
        'sh', '-c', 'ulimit -v 4000000 && exec "$0" "$@"', neko.exePath, 'run',
        path.join(import.meta.dirname, 'helpers', 'wasm-memory-limited.js'),
    ]);

    assert.eq(status.exit_status, 0, stderr);
    assert.eq(stdout, JSON.stringify({
        tooMuch: [ 'RangeError', -1 ],
        tooMuchForTheSecond: 'RangeError',
        pagesAfterThat: 1,
        little: [ 1, 101 ],
        pagesAtTheEnd: 201,
        byte: 7,
        importWithSmallerMaximum: 'LinkError',
    }));
}
