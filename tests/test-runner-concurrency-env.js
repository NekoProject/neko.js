import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// `neko test` refuses a concurrency it can't use. It used to run no test at all then, and succeed.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-runner-test-XXXXXX'));

function runTests(vars) {
    // An empty value counts as not set, so this also hides the variables of the test run itself.
    const env = { NEKO_TEST_CONCURRENCY: '', TJS_TEST_CONCURRENCY: '', ...vars };

    return runProgram([ neko.exePath, 'test', tmpDir ], { env });
}

try {
    await neko.writeFile(path.join(tmpDir, 'test-fail.js'), 'throw new Error("must fail");\n');

    for (const name of [ 'NEKO_TEST_CONCURRENCY', 'TJS_TEST_CONCURRENCY' ]) {
        for (const value of [ '0', '-1', '1.5', 'bad' ]) {
            const { status, stdout, stderr } = await runTests({ [name]: value });

            assert.eq(status.exit_status, 1, `${name}=${value} is an error`);
            assert.ok(stderr.includes(`${name} must be a positive integer`), `${name}=${value}: ${stderr}`);
            assert.eq(stdout, '', `${name}=${value} runs no test`);
        }

        const { stdout } = await runTests({ [name]: '2' });

        assert.ok(stdout.includes('must fail'), `${name}=2 runs the test`);
    }

    const { stdout } = await runTests();

    assert.ok(stdout.includes('must fail'), 'empty variables run the test');

    const fallback = await runTests({ TJS_TEST_CONCURRENCY: '0' });

    assert.ok(fallback.stderr.includes('TJS_TEST_CONCURRENCY'), 'an empty NEKO_TEST_CONCURRENCY does not hide the other name');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
