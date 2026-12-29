// Between looking at a directory and opening it, remove() lost the race against someone who puts a
// symbolic link in its place, and emptied the directory behind the link.
import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));
const kept = path.join(dir, 'kept');
const cache = path.join(dir, 'cache');
const swapped = path.join(cache, 'dir');
const link = path.join(dir, 'link');
let swapper;

// All of it fails now and then, when the paths are swapped in between.
async function reset() {
    await neko.remove(link).catch(() => {});
    await neko.remove(cache).catch(() => {});
    await neko.makeDir(swapped, { recursive: true }).catch(() => {});
    await neko.writeFile(path.join(swapped, 'inner'), '').catch(() => {});
    await neko.symlink(kept, link, { type: 'directory' }).catch(() => {});
}

async function startSwapping() {
    let proc;

    try {
        proc = neko.spawn([ 'python3', path.join(import.meta.dirname, 'helpers', 'swap-paths.py'), swapped, link ], {
            stdout: 'pipe',
            stderr: 'ignore'
        });
    } catch {
        return null;
    }

    const { value } = await proc.stdout.getReader().read();

    if (value === undefined) {
        await proc.wait();

        return null;
    }

    return proc;
}

try {
    await neko.makeDir(kept);
    await neko.writeFile(path.join(kept, 'file'), 'keep');
    await reset();

    swapper = await startSwapping();

    if (swapper) {
        const end = performance.now() + 3000;

        for (let i = 0; i < 500 && performance.now() < end; i++) {
            await neko.remove(cache).catch(() => {});
            assert.ok(await neko.stat(path.join(kept, 'file')).catch(() => null), `the file is still there after ${i} rounds`);
            await reset();
        }
    } else {
        // A test that passes does not show that it checked nothing, and macOS is only tested there.
        const mustSwap = neko.env.GITHUB_ACTIONS === 'true' && navigator.userAgentData.platform === 'macOS';

        assert.ok(!mustSwap, 'python3 can swap two paths');
        console.log('Skipping the race: it needs python3 and a system that can swap two paths');
    }
} finally {
    swapper?.kill('SIGKILL');
    await swapper?.wait();
    await neko.remove(dir);
}
