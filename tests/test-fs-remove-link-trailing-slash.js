// With a slash at the end, the system follows a symbolic link. remove() must not do that, also not
// for a link that it is not allowed to delete: see test-fs-remove-undeletable-link.js.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const program = `
    const code = await neko.remove('/proc/self/cwd/').then(() => 'removed', e => e.code);
    const { isFile } = await neko.stat('file').catch(() => ({}));

    console.log(code, isFile);
`;

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));
    const target = path.join(dir, 'target');
    const link = path.join(dir, 'link');

    try {
        await neko.makeDir(target);
        await neko.writeFile(path.join(target, 'file'), 'keep');
        await neko.symlink(target, link);

        for (const name of [ `${link}/`, `${link}//`, path.join(target, 'file/') ]) {
            const code = await neko.remove(name).then(() => 'removed', e => e.code);

            assert.eq(code, 'ENOTDIR', name);
        }

        assert.ok((await neko.lstat(link)).isSymbolicLink, 'the link is still there');

        const dangling = path.join(dir, 'dangling');

        await neko.symlink('missing', dangling);
        await neko.remove(`${dangling}/`);
        assert.ok((await neko.lstat(dangling)).isSymbolicLink, 'as in Node.js, a link to nothing stays without an error');
        assert.ok((await neko.stat(path.join(target, 'file'))).isFile, 'the file is still there');

        const asRoot = neko.system.userInfo.userId === 0 ? [] : [ 'unshare', '-Ur' ];
        const canBeRoot = navigator.userAgentData.platform === 'Linux'
            && await runProgram([ ...asRoot, 'true' ]).then(({ status }) => status.exit_status === 0, () => false);

        if (canBeRoot) {
            const { stdout, stderr } = await runProgram([ ...asRoot, neko.exePath, 'eval', program ], { cwd: target });

            assert.eq(stdout, 'ENOTDIR true', `the file behind the undeletable link stays: ${stderr}`);
        }

        await neko.remove(`${target}//`);
        assert.eq(await neko.stat(target).catch(e => e.code), 'ENOENT', 'a directory is removed');
    } finally {
        await neko.remove(dir);
    }
}
