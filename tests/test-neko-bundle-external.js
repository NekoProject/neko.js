import assert from 'neko:assert';
import path from 'neko:path';


const inputFile = path.join(import.meta.dirname, 'helpers', 'bundle-input-neko.js');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-bundle-test-XXXXXX'));

try {
    const outfile = path.join(tmpDir, 'external.js');
    const proc = neko.spawn([ neko.exePath, 'bundle', inputFile, outfile ], { stdout: 'pipe', stderr: 'pipe' });
    const [ status, , stderr ] = await Promise.all([
        proc.wait(),
        proc.stdout.text(),
        proc.stderr.text(),
    ]);

    assert.eq(status.exit_status, 0, `bundling succeeds, stderr: ${stderr}`);

    const content = new TextDecoder().decode(await neko.readFile(outfile));

    assert.ok(content.includes('neko:path'), 'neko:path import is preserved');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
