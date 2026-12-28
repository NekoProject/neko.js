import assert from 'neko:assert';


const code = 'console.log(JSON.stringify({ ...import.meta }))';

// neko.spawn() makes its pipes from sockets, which /dev/stdin can't open.
async function run(args) {
    const proc = neko.spawn([ 'sh', '-c', `printf %s "$1" | "$0" run ${args}`, neko.exePath, code ], {
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [ stdout, stderr, status ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

    assert.eq(status.exit_status, 0, stderr);

    return JSON.parse(stdout);
}

function check(meta, base) {
    assert.ok(meta.main, 'is the main module');
    assert.eq(meta.path, `${meta.dirname}/${meta.basename}`);
    assert.eq(meta.url, `file://${meta.path}`);

    // Other systems have a real path for it.
    if (navigator.userAgentData.platform === 'Linux') {
        assert.eq(meta.basename, base);
    }
}

if (navigator.userAgentData.platform !== 'Windows') {
    check(await run('/dev/stdin'), 'stdin');

    // What a shell makes of `neko run <(command)`.
    check(await run('/dev/fd/3 3<&0 </dev/null'), '3');
}
