// neko keeps ignoring a signal that whoever started it ignores. A script without job control does
// that with SIGINT for the programs it runs in the background, so that Ctrl+C does not end them.
import assert from 'neko:assert';


async function check(signal) {
    const code = `neko.kill(neko.pid, '${signal}'); console.log('still running');`;
    const proc = neko.spawn([ 'sh', '-c', `trap '' ${signal.slice(3)}; exec "$0" eval "$1"`, neko.exePath, code ], {
        stdout: 'pipe',
    });

    assert.eq(await proc.stdout.text(), 'still running\n');
    assert.eq((await proc.wait()).exit_status, 0);
}

if (navigator.userAgentData.platform !== 'Windows') {
    await Promise.all([ check('SIGINT'), check('SIGTERM') ]);
}
