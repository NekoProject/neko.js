// Such a write counted as successful, and only the next one failed.
import assert from 'neko:assert';

import { runWithOverlappedStdout } from './helpers/overlapped-stdout.js';

if (navigator.userAgentData.platform === 'Windows') {
    const { status } = await runWithOverlappedStdout(
        'neko.exit(await neko.stdout.getWriter().write(new Uint8Array(4000000)).then(() => 1, e => e.code ? 42 : 2));',
        async socket => {
            const reader = (await socket.opened).readable.getReader();

            await reader.read();
            await reader.cancel();
            reader.releaseLock();
            socket.close();
        }
    );

    assert.eq(status, 42, 'the write that is interrupted rejects');
}
