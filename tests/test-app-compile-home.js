import assert from 'neko:assert';
import path from 'neko:path';


// A NEKO_HOME inherited from the environment locates the cache, but the app
// itself must see its own cache directory in both variables.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-XXXXXX'));
const origCwd = neko.cwd;

neko.chdir(tmpDir);

try {
    const initStatus = await neko.spawn([ neko.exePath, 'app', 'init' ], { stdout: 'ignore' }).wait();

    assert.eq(initStatus.exit_status, 0, 'app init succeeded');

    await neko.writeFile(
        path.join(tmpDir, 'app', 'src', 'main.js'),
        'console.log(JSON.stringify([ neko.env.NEKO_HOME, neko.env.TJS_HOME ]));\n'
    );

    const compileProc = neko.spawn([ neko.exePath, 'app', 'compile', 'myapp' ], { stdout: 'pipe' });
    const [ compileStatus, compileOut ] = await Promise.all([ compileProc.wait(), compileProc.stdout.text() ]);

    assert.eq(compileStatus.exit_status, 0, 'app compile succeeded');

    const buildId = compileOut.match(/\(build ([0-9a-f]+)\)/)[1];
    const exeFileName = navigator.userAgentData.platform === 'Windows' ? 'myapp.exe' : 'myapp';
    const nekoHome = path.join(tmpDir, 'home');
    const proc = neko.spawn(path.join(tmpDir, exeFileName), {
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...neko.env, NEKO_HOME: nekoHome },
    });
    const [ status, stdout, stderr ] = await Promise.all([
        proc.wait(),
        proc.stdout.text(),
        proc.stderr.text(),
    ]);

    assert.eq(status.exit_status, 0, `the app runs, stderr: ${stderr}`);

    const cacheDir = path.join(nekoHome, 'tpk_cache', buildId);
    const [ appNekoHome, appTjsHome ] = JSON.parse(stdout);

    assert.eq(appNekoHome, cacheDir, 'NEKO_HOME is the app cache directory');
    assert.eq(appTjsHome, cacheDir, 'TJS_HOME is the app cache directory');
} finally {
    neko.chdir(origCwd);
    await neko.remove(tmpDir, { recursive: true });
}
