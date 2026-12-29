import path from 'neko:path';


/**
 * Calls fn(dir) with a new directory that has these files, given as { path: content }. A
 * content of { link: target } makes a symbolic link. The path of the directory itself has none.
 */
export async function withTree(tree, fn) {
    const dir = await neko.realPath(await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-symlink-XXXXXX')));

    try {
        for (const [ name, content ] of Object.entries(tree)) {
            const file = path.join(dir, name);

            await neko.makeDir(path.dirname(file), { recursive: true });

            if (typeof content === 'string') {
                await neko.writeFile(file, content);
            } else {
                await symlink(path.join(dir, content.link), file);
            }
        }

        await fn(dir);
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}

/** The target is absolute: wine can't follow links with '..' in them. */
export async function symlink(target, file) {
    await neko.symlink(target, file, { type: path.extname(target) ? 'file' : 'directory' });
}
