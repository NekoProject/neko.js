import assert from 'neko:assert';
import path from 'neko:path';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-home-test-XXXXXX'));

async function createdHomes(vars) {
    const env = { ...neko.env };

    delete env.NEKO_HOME;
    delete env.TJS_HOME;
    Object.assign(env, vars);

    const status = await neko.spawn([ neko.exePath, 'eval', '1' ], { env }).wait();

    assert.eq(status.exit_status, 0, 'the process exits cleanly');

    const created = [];

    for (const [ name, dir ] of Object.entries(vars)) {
        try {
            await neko.stat(dir);
            created.push(name);
        } catch (_) {
            // Not created.
        }
    }

    return created.join();
}

try {
    assert.eq(await createdHomes({
        NEKO_HOME: path.join(tmpDir, 'both-neko'),
        TJS_HOME: path.join(tmpDir, 'both-tjs'),
    }), 'NEKO_HOME', 'NEKO_HOME takes precedence over TJS_HOME');

    assert.eq(await createdHomes({
        TJS_HOME: path.join(tmpDir, 'only-tjs'),
    }), 'TJS_HOME', 'TJS_HOME is used when NEKO_HOME is not set');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
