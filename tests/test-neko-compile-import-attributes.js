// A standalone executable imports files with the type that the code asks for.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-attributes-XXXXXX'));
const options = { cwd: dir, env: { NEKO_HOME: path.join(dir, 'home') } };
const suffix = navigator.userAgentData.platform === 'Windows' ? '.exe' : '';

try {
    await neko.writeFile(path.join(dir, 'data'), '{ "a": 1 }');
    await neko.writeFile(path.join(dir, 'main.js'), `
        import text from './data' with { type: 'text' };
        import bytes from './data' with { type: 'bytes' };
        import json from './data' with { type: 'json' };
        const { default: dynamic } = await import('./data', { with: { type: 'text' } });
        console.log(JSON.stringify([ text, bytes.length, json, dynamic ]));
    `);

    const compiled = await runProgram([ neko.exePath, 'compile', 'main.js', 'program' ], options);

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    for (const command of [ [ neko.exePath, 'run', 'main.js' ], [ path.join(dir, `program${suffix}`) ] ]) {
        const { stdout, stderr } = await runProgram(command, options);

        assert.eq(stdout.trim(), '["{ \\"a\\": 1 }",10,{"a":1},"{ \\"a\\": 1 }"]', `${command}: ${stderr}`);
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
