import assert from 'neko:assert';


const code = `
    const data = await neko.readFile('/dev/stdin');

    console.log(data.length, new TextDecoder().decode(data.subarray(-3)));
`;

// neko.spawn() makes its pipes from sockets, which /dev/stdin can't open.
async function readFrom(command) {
    const proc = neko.spawn([ 'sh', '-c', `${command} | "$0" eval "$1"`, neko.exePath, code ], {
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [ stdout, stderr, status ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

    assert.eq(status.exit_status, 0, stderr);

    return stdout.trim();
}

if (navigator.userAgentData.platform !== 'Windows') {
    const results = await Promise.all([
        readFrom('printf abc'),
        readFrom(':'),
        readFrom('(printf abc; sleep 0.2; printf def)'),
        readFrom('(head -c 200000 /dev/zero; printf end)'),
    ]);

    assert.eq(results[0], '3 abc', 'reads a pipe');
    assert.eq(results[1], '0', 'reads an empty pipe');
    assert.eq(results[2], '6 def', 'reads a pipe until its end, not just what is there');
    assert.eq(results[3], '200003 end', 'reads more than one buffer from a pipe');
}
