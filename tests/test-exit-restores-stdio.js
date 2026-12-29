// neko makes the pipes that it uses as stdin and stdout non-blocking, and undoes that when it exits
// or SIGTERM ends it, like Node does. The next program that uses the same pipe would fail with EAGAIN
// otherwise.
import assert from 'neko:assert';


const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Runs code in neko, then a shell command with the same stdin and stdout if neko ended as expected.
function spawnBefore(command, code, status = 0) {
    return neko.spawn([ 'sh', '-c', `"$0" eval "$1"; [ $? = ${status} ] && ${command}`, neko.exePath, code ], {
        stdin: 'pipe',
        stdout: 'pipe',
    });
}

async function checkStdin(end, status) {
    const proc = spawnBefore('echo ended && cat', `neko.stdin.isTerminal; ${end}`, status);
    const writer = proc.stdin.getWriter();
    let output = '';

    for await (const chunk of proc.stdout.pipeThrough(new TextDecoderStream())) {
        output += chunk;

        if (output === 'ended\n') {
            // cat waits for input by now.
            await delay(50);
            // Rejects if cat has failed, which the assertions show better.
            await writer.write(new TextEncoder().encode('input')).then(() => writer.close()).catch(() => {});
        }
    }

    assert.eq(output, 'ended\ninput');
    assert.eq((await proc.wait()).exit_status, 0);
}

async function checkStdout() {
    const proc = spawnBefore('head -c 1000000 /dev/zero', 'neko.stdout.isTerminal');

    // Until head has filled the pipe.
    await delay(200);
    assert.eq((await proc.stdout.bytes()).length, 1_000_000);
    assert.eq((await proc.wait()).exit_status, 0);
}

if (navigator.userAgentData.platform !== 'Windows') {
    await Promise.all([
        checkStdin('', 0),
        checkStdin('neko.kill(neko.pid, "SIGTERM"); setTimeout(() => {}, 5000);', 128 + 15),
        checkStdout(),
    ]);
}
