// WAMR logs nothing to the output of the program, which another program may parse (NJS-472).

import assert from 'neko:assert';
import path from 'neko:path';

const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'wasm-warnings.js') ], {
    stdout: 'pipe',
    stderr: 'pipe',
});
const [ stdout, stderr, status ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

assert.eq(stderr, '');
assert.eq(stdout, 'true\nend\n');
assert.eq(status.exit_status, 0);
assert.eq(status.term_signal, null);
