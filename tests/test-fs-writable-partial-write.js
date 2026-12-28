// A write to the `writable` of a file rejects when only a part of the chunk fits,
// and so does pipeTo(). The stream wrote once, and succeeded with an incomplete file.
import assert from 'neko:assert';
import path from 'neko:path';

import { runWithFileSizeLimit } from './helpers/file-size-limit.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-writable-partial-XXXXXX'));

    try {
        const writes = {
            write: `
                const writer = f.writable.getWriter();
                writer.closed.catch(e => console.log('closed', e.code));
                await writer.write(new Uint8Array(4096))
                    .then(() => console.log('written'), e => console.log(e.code));
            `,
            pipeTo: `
                await new Blob([ new Uint8Array(4096) ]).stream().pipeTo(f.writable)
                    .then(() => console.log('written'), e => console.log(e.code));
            `,
        };
        const expected = { write: 'EFBIG\nclosed EFBIG', pipeTo: 'EFBIG' };

        for (const [ name, code ] of Object.entries(writes)) {
            const file = path.join(dir, `${name}.dat`);
            const { status, stdout, stderr } = await runWithFileSizeLimit(`
                const f = await neko.open(neko.env.OUT, 'w');
                ${code}
                await f.close();
            `, file);

            assert.eq(status.exit_status, 0, stderr);
            assert.eq(stdout, expected[name], `${name}: the chunk does not fit`);

            const { size } = await neko.stat(file);

            assert.ok(size > 0 && size < 4096, `${name}: a part was written: ${size}`);
        }
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
