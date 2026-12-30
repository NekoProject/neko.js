// A program that has written to such a pipe never ended, because the write was never completed.
import assert from 'neko:assert';

import { runWithOverlappedStdout } from './helpers/overlapped-stdout.js';

if (navigator.userAgentData.platform === 'Windows') {
    const { status, output } = await runWithOverlappedStdout(
        'await neko.stdout.getWriter().write(new Uint8Array(200000));',
        async socket => new Response((await socket.opened).readable).bytes()
    );

    assert.eq(output.byteLength, 200_000, 'everything arrives');
    assert.eq(status, 0, 'the program ends by itself');
}
