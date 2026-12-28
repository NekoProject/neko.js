// neko.stdout reports an error when it is a file and only a part of the chunk fits.
// It wrote once, and the rest of the output was missing without an error.
import assert from 'neko:assert';
import path from 'neko:path';

import { runWithFileSizeLimit } from './helpers/file-size-limit.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-stdout-partial-XXXXXX'));

    try {
        const file = path.join(dir, 'out.dat');
        const { status, stderr } = await runWithFileSizeLimit(`
            const writer = neko.stdout.getWriter();
            const closed = writer.closed.then(() => 'written', e => e.code);
            await writer.write(new Uint8Array(4096)).then(() => writer.close()).catch(() => {});
            console.error(await closed);
        `, file, 'exec "$0" "$@" > "$OUT"');

        assert.eq(status.exit_status, 0, stderr);
        assert.eq(stderr.trim(), 'EFBIG', 'the chunk does not fit');

        const { size } = await neko.stat(file);

        assert.ok(size > 0 && size < 4096, `a part was written: ${size}`);
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
