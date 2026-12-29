// remove() emptied the directory behind a symbolic link that it was not allowed to delete, such as
// one of another user in a sticky directory. That takes two users, but the kernel gives the same
// EPERM to root for /proc/self/cwd, and anyone can be root in a user namespace of their own.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const program = `
    const code = await neko.remove('/proc/self/cwd').then(() => 'removed', e => e.code);
    const { isFile } = await neko.stat('file');

    console.log(code, isFile);
`;

if (navigator.userAgentData.platform === 'Linux') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));

    try {
        await neko.writeFile(path.join(dir, 'file'), 'keep');

        const asRoot = neko.system.userInfo.userId === 0 ? [] : [ 'unshare', '-Ur' ];
        const canBeRoot = await runProgram([ ...asRoot, 'true' ])
            .then(({ status }) => status.exit_status === 0, () => false);

        if (canBeRoot) {
            const { stdout, stderr } = await runProgram([ ...asRoot, neko.exePath, 'eval', program ], { cwd: dir });

            assert.eq(stdout, 'EPERM true', `the link fails, and the file behind it stays: ${stderr}`);
        }
    } finally {
        await neko.remove(dir);
    }
}
