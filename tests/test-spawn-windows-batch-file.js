import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform !== 'Windows') {
    neko.exit(0);
}

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-batch-XXXXXX'));

function assertRefused(args, options) {
    assert.throws(
        () => neko.spawn(args, { stdout: 'pipe', stderr: 'pipe', ...options }),
        { code: 'EINVAL' },
        JSON.stringify([ args, options ]),
    );
}

try {
    for (const name of [ 'script.cmd', 'script.bat' ]) {
        const file = await neko.open(path.join(tmpDir, name), 'w');

        await file.write(new TextEncoder().encode('@echo ran %*\r\n'));
        await file.close();
    }

    const script = path.join(tmpDir, 'script');

    for (const extension of [ '.cmd', '.bat', '.CMD', '.Bat', '.cmd.', '.cmd ', '.bat. .' ]) {
        assertRefused([ script + extension, 'view', 'left-pad&echo.INJECTED' ]);
    }

    assertRefused(`${script}.cmd`);
    assertRefused([ `${script}.cmd` ], { windowsVerbatimArguments: true });
    assertRefused([ 'script.cmd' ], { env: { ...neko.env, PATH: tmpDir } });

    // Only the end of the name counts.
    const program = path.join(tmpDir, 'script.cmd.exe');

    await neko.copyFile(neko.exePath, program);

    const proc = neko.spawn([ program, '--version' ], { stdout: 'ignore' });

    assert.eq((await proc.wait()).exit_status, 0);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
