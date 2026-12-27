import assert from 'neko:assert';
import path from 'neko:path';


const inputFile = path.join(import.meta.dirname, 'helpers', 'bundle-input-neko.js');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-test-XXXXXX'));

try {
    const exeName = navigator.userAgentData.platform === 'Windows' ? 'app.exe' : 'app';
    const exePath = path.join(tmpDir, exeName);
    const compileStatus = await neko.spawn([ neko.exePath, 'compile', inputFile, exePath ]).wait();

    assert.eq(compileStatus.exit_status, 0, 'compiling succeeds');

    const proc = neko.spawn(exePath, { stdout: 'pipe', stderr: 'pipe' });
    const [ status, stdout, stderr ] = await Promise.all([
        proc.wait(),
        proc.stdout.text(),
        proc.stderr.text(),
    ]);

    assert.eq(status.exit_status, 0, `the executable runs, stderr: ${stderr}`);
    assert.eq(stdout.trim(), path.join('a', 'b'), 'the neko: module works in the executable');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
