import assert from 'neko:assert';

for (const windowsVerbatimArguments of [ 0, 1, '', 'true', {} ]) {
    assert.throws(
        () => neko.spawn([ neko.exePath, '--version' ], { stdout: 'ignore', windowsVerbatimArguments }),
        TypeError,
        `${JSON.stringify(windowsVerbatimArguments)} is not a boolean`,
    );
}
