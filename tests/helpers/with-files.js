import path from 'neko:path';


/**
 * Calls fn with a new directory that contains files, as { 'path/in/it.js': content }, and removes it afterwards.
 */
export async function withFiles(files, fn) {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-files-XXXXXX'));

    try {
        for (const [ name, content ] of Object.entries(files)) {
            const file = path.join(dir, name);

            await neko.makeDir(path.dirname(file), { recursive: true });
            await neko.writeFile(file, content);
        }

        await fn(dir);
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
