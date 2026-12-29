// remove() rejected at the first error, whatever maxRetries said. A mount point answers EBUSY until
// it is unmounted, and anyone can mount in a user namespace of their own.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const program = `
    const run = (...args) => neko.spawn(args).wait();
    const remove = options => neko.remove('mounted', options).then(() => 'removed', e => e.code);

    await run('mount', '-t', 'tmpfs', 'none', 'mounted');

    const start = performance.now();
    const codes = [ await remove(), await remove({ maxRetries: undefined }), await remove({ maxRetries: 2, retryDelay: 20 }) ];
    const waited = performance.now() - start >= 60;

    setTimeout(() => run('umount', 'mounted'), 50);
    codes.push(await remove({ maxRetries: 100, retryDelay: 1 }));

    console.log(...codes, waited);
`;

if (navigator.userAgentData.platform === 'Linux') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));

    try {
        await neko.makeDir(path.join(dir, 'mounted'));

        const canMount = await runProgram([ 'unshare', '-Urm', 'mount', '-t', 'tmpfs', 'none', 'mounted' ], { cwd: dir })
            .then(({ status }) => status.exit_status === 0, () => false);

        if (canMount) {
            const { stdout, stderr } = await runProgram([ 'unshare', '-Urm', neko.exePath, 'eval', program ], { cwd: dir });

            assert.eq(stdout, 'EBUSY EBUSY EBUSY removed true', stderr);
        }
    } finally {
        await neko.remove(dir);
    }
}
