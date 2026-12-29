// With a limit on the address space, memories leave some of it to everything else. A Worker
// needs it for its stack (NJS-312).

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// See test-wasm-memory-address-space.js.
if (navigator.userAgentData.platform === 'Linux' && !neko.env.ASAN_OPTIONS) {
    const { status, stdout, stderr } = await runProgram([
        'sh', '-c', 'ulimit -v 4000000 && exec "$0" "$@"', neko.exePath, 'run',
        path.join(import.meta.dirname, 'helpers', 'wasm-memory-limited-worker.js'),
    ]);

    assert.eq(status.exit_status, 0, stderr);
    assert.eq(stdout, '10 runs');
}
