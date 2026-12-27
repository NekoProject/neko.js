import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// The time limit of a test includes its output: a process that the test started can hold the pipes
// open, both after the test has ended and after the limit has killed it.
if (navigator.userAgentData.platform === 'Windows' || neko.env.TJS_GC_STRESS) {
    // On Windows, libuv ends the processes of a test together with it. Under GC stress, the tests don't
    // get to start one within the limit.
    neko.exit(0);
}

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-runner-test-XXXXXX'));
const pidFiles = [ 'ends', 'hangs' ].map(name => path.join(tmpDir, name));

const start = pidFile => `
    const proc = neko.spawn([ neko.exePath, 'eval', 'setTimeout(() => {}, 20000)' ], { stdout: 'inherit', stderr: 'inherit' });

    await neko.writeFile(${JSON.stringify(pidFile)}, String(proc.pid));
    console.log('started');
`;

try {
    await neko.writeFile(path.join(tmpDir, 'test-ends.js'), `${start(pidFiles[0])} neko.exit(0);`);
    await neko.writeFile(path.join(tmpDir, 'test-hangs.js'), `${start(pidFiles[1])} setInterval(() => {}, 1000);`);

    const { status, stdout } = await runProgram([ neko.exePath, 'test', tmpDir ], { env: { NEKO_TEST_TIMEOUT: '3000' } });

    for (const pidFile of pidFiles) {
        const pid = Number(new TextDecoder().decode(await neko.readFile(pidFile)));

        // Throws when there is no such process: then the runner has waited for it.
        neko.kill(pid, 'SIGKILL');
    }

    assert.notEq(status.exit_status, 0, 'the run fails');
    assert.eq(stdout.match(/TIMEOUT/g)?.length, 2, `both tests are over the limit: ${stdout}`);
    assert.eq(stdout.match(/^started$/gm)?.length, 2, `the output until then is shown: ${stdout}`);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
