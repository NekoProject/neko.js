import assert from 'neko:assert';
import path from 'neko:path';


const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-runner-test-XXXXXX'));

async function runnerOutput(vars) {
    const env = { ...neko.env };

    delete env.NEKO_TEST_TIMEOUT;
    delete env.TJS_TEST_TIMEOUT;
    Object.assign(env, vars);

    const proc = neko.spawn([ neko.exePath, 'test', tmpDir ], { env, stdout: 'pipe', stderr: 'pipe' });
    const [ , stdout ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    return stdout;
}

try {
    await neko.writeFile(path.join(tmpDir, 'test-sleep.js'), 'setTimeout(() => {}, 5000);\n');

    const both = await runnerOutput({ NEKO_TEST_TIMEOUT: '100', TJS_TEST_TIMEOUT: '60000' });

    assert.ok(both.includes('TIMEOUT'), 'NEKO_TEST_TIMEOUT takes precedence over TJS_TEST_TIMEOUT');

    const fallback = await runnerOutput({ TJS_TEST_TIMEOUT: '100' });

    assert.ok(fallback.includes('TIMEOUT'), 'TJS_TEST_TIMEOUT is used when NEKO_TEST_TIMEOUT is not set');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
