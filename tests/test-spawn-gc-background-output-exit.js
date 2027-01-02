// A program that reads the output of a process in the background only to discard it can end before that
// process does, as if the GC had never collected the stream of the output.
import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform !== 'Windows') {
    const program = path.join(import.meta.dirname, 'helpers', 'unread-background-output.js');
    const proc = neko.spawn([ neko.exePath, 'run', program ], { stdin: 'pipe' });

    assert.eq((await proc.wait()).exit_status, 0);

    // Now the process in the background may end too.
    await proc.stdin.close();
}
