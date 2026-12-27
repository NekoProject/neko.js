import assert from 'tjs:assert';
import path from 'tjs:path';

import { runProgram } from './helpers/run-program.js';


// The processes get a data directory of their own: the default one has the localStorage of the
// person who runs the tests.
const tmpDir = await tjs.makeTempDir(path.join(tjs.tmpDir, 'tjs-storage-XXXXXX'));

async function evaluate(code) {
    const { status, stdout, stderr } = await runProgram([ tjs.exePath, 'eval', code ], { env: { NEKO_HOME: tmpDir } });

    assert.eq(status.exit_status, 0, `the process succeeds: ${stderr}`);

    return JSON.parse(stdout);
}

try {
    const first = await evaluate(`
        const before = localStorage.getItem('foo');

        localStorage.setItem('cleared', 1);
        localStorage.clear();
        localStorage.setItem('removed', 1);
        localStorage.removeItem('removed');
        localStorage.setItem('foo', 123);
        console.log(JSON.stringify([ before, localStorage.getItem('foo'), localStorage.length ]));
    `);

    assert.eq(first, [ null, '123', 1 ], 'the values are there in the process that stored them');

    const second = await evaluate(`
        const values = [ 'foo', 'cleared', 'removed' ].map(key => localStorage.getItem(key));

        console.log(JSON.stringify([ ...values, localStorage.length ]));
    `);

    assert.eq(second, [ '123', null, null, 1 ], 'the next process has the same values');
} finally {
    await tjs.remove(tmpDir, { recursive: true });
}
