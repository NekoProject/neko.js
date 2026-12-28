// A program can be started without stdin, stdout or stderr (`2>&-`). neko opens /dev/null in
// their place, like Node does. Otherwise its event loop got their numbers: neko.stderr was
// undefined, and a child that inherits stderr got the event loop.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const code = `
    const result = { types: [ neko.stdin.type, neko.stdout.type, neko.stderr.type ] };

    if (neko.env.CLOSED.includes('0')) {
        const { done } = await neko.stdin.getReader().read();

        result.eof = done;
    }

    for (const name of [ 'stdout', 'stderr' ]) {
        const writer = neko[name].getWriter();

        await writer.write(new TextEncoder().encode(name));
        writer.releaseLock();
    }

    const child = neko.spawn([ 'sh', '-c', 'cat && echo out && echo err >&2' ], {
        stdin: neko.env.CLOSED.includes('0') ? 'inherit' : 'ignore',
        stdout: 'inherit',
        stderr: 'inherit',
    });

    result.child = (await child.wait()).exit_status;
    await neko.writeFile(neko.env.OUT, JSON.stringify(result));
`;

async function check(closed, dir) {
    const file = path.join(dir, `closed-${closed.join('-')}.json`);
    const redirections = closed.map(fd => `${fd}>&-`).join(' ');
    const { status, stdout, stderr } = await runProgram([
        'sh', '-c', `exec "$0" "$@" ${redirections}`, neko.exePath, 'eval', code,
    ], { env: { OUT: file, CLOSED: closed.join() }, stdin: 'ignore' });
    const message = `without ${closed}: ${stderr}`;

    assert.eq(status.exit_status, 0, message);

    const result = JSON.parse(new TextDecoder().decode(await neko.readFile(file)));

    // The others are /dev/null for stdin, and pipes.
    assert.deepEqual(result.types, [ 'file', ...[ 1, 2 ].map(fd => closed.includes(fd) ? 'file' : 'pipe') ], message);
    assert.eq(result.eof, closed.includes(0) ? true : undefined, message);
    assert.eq(result.child, 0, message);

    assert.eq(stdout, closed.includes(1) ? '' : 'stdoutout', message);
    assert.eq(stderr.trim(), closed.includes(2) ? '' : 'stderrerr', message);
}

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-closed-stdio-XXXXXX'));

    try {
        await Promise.all([ [ 0 ], [ 1 ], [ 2 ], [ 1, 2 ], [ 0, 1, 2 ] ].map(closed => check(closed, dir)));
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
