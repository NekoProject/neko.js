import assert from 'neko:assert';

// Linux only: macOS can't open a path of more than 1023 bytes, and Windows has limits of its own.
if (navigator.userAgentData.platform === 'Linux') {
    const tmpDir = await neko.makeTempDir('test-fswatch-long-path-XXXXXX');

    try {
        for (const length of [ 1023, 1024, 1025, 4095 ]) {
            const path = tmpDir.padEnd(length, '/');
            const watcher = neko.watch(path, () => {});

            try {
                assert.eq(watcher.path, path, `path of ${length} bytes`);
            } finally {
                watcher.close();
            }
        }
    } finally {
        await neko.remove(tmpDir);
    }
}
