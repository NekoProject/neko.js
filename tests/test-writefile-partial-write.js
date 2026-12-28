// neko.writeFile() rejects when only a part of the data fits. It wrote once, and
// succeeded with an incomplete file.
import assert from 'neko:assert';
import path from 'neko:path';

import { runWithFileSizeLimit } from './helpers/file-size-limit.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-writefile-partial-XXXXXX'));

    try {
        for (const data of [ 'new Uint8Array(4096)', '"a".repeat(4096)' ]) {
            const file = path.join(dir, 'data.dat');
            const { status, stdout, stderr } = await runWithFileSizeLimit(`
                await neko.writeFile(neko.env.OUT, ${data})
                    .then(() => console.log('written'), e => console.log(e.code));
            `, file);

            assert.eq(status.exit_status, 0, stderr);
            assert.eq(stdout, 'EFBIG', `${data} does not fit`);

            const { size } = await neko.stat(file);

            assert.ok(size > 0 && size < 4096, `a part was written: ${size}`);
        }
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
