import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform !== 'Windows') {
    neko.exit(0);
}

const script = path.join(import.meta.dirname, 'helpers', 'print-args.js');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-verbatim-XXXXXX'));

try {
    const program = path.join(tmpDir, 'my tools', 'ed.exe');

    await neko.makeDir(path.dirname(program));
    await neko.copyFile(neko.exePath, program);

    const command = `"${program}" run "${script}" --wait "文件 名.txt"`;
    const proc = neko.spawn([ 'cmd.exe', '/d', '/s', '/c', `"${command}"` ], {
        stdout: 'pipe',
        stderr: 'pipe',
        windowsVerbatimArguments: true,
    });
    const [ status, stdout, stderr ] = await Promise.all([
        proc.wait(),
        proc.stdout.text(),
        proc.stderr.text(),
    ]);

    assert.eq(status.exit_status, 0, `cmd.exe failed: ${stderr}`);
    assert.equal(JSON.parse(stdout), [ '--wait', '文件 名.txt' ]);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
