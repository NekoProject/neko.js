import assert from 'neko:assert';

async function check(name, report) {
    const proc = neko.spawn([ neko.exePath, 'eval', `
        for await (const _ of neko.stdin);

        const writer = neko.${name}.getWriter();
        const error = await writer.write(Uint8Array.of(65)).then(() => null, e => e);
        const same = await writer.closed.catch(e => e === error);

        ${report}(JSON.stringify([ error?.code, same ]));
    ` ], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });

    await proc[name].cancel();
    await proc.stdin.close();

    const output = await proc[name === 'stdout' ? 'stderr' : 'stdout'].text();

    assert.eq((await proc.wait()).exit_status, 0, output);

    const [ code, same ] = JSON.parse(output);

    // Windows has several errors for this.
    assert.ok(navigator.userAgentData.platform === 'Windows' ? code : code === 'EPIPE', `${name}: ${code}`);
    assert.ok(same, `closed of ${name} rejects with the same error`);
}

await Promise.all([ check('stdout', 'console.error'), check('stderr', 'console.log') ]);
