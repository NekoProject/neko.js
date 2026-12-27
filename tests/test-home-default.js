import assert from 'neko:assert';
import path from 'neko:path';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-home-test-XXXXXX'));

try {
    const env = { ...neko.env, HOME: tmpDir, USERPROFILE: tmpDir };

    delete env.NEKO_HOME;
    delete env.TJS_HOME;

    const status = await neko.spawn([ neko.exePath, 'eval', '1' ], { env }).wait();

    assert.eq(status.exit_status, 0, 'the process exits cleanly');

    const entries = [];

    for await (const { name } of await neko.readDir(tmpDir)) {
        entries.push(name);
    }

    assert.eq(entries.join(), '.neko', 'only ~/.neko is created');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
