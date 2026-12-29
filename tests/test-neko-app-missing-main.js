// An app whose entry point would not be in the package is not built.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-main-XXXXXX'));
const options = { cwd: dir, env: { NEKO_HOME: path.join(dir, 'home') } };
const suffix = navigator.userAgentData.platform === 'Windows' ? '.exe' : '';

async function build(manifest) {
    await neko.writeFile(path.join(dir, 'app', 'app.json'), JSON.stringify({ version: 0, ...manifest }));

    const results = [];

    for (const [ command, outfile ] of [ [ 'pack', 'out.tpk' ], [ 'compile', 'out' ] ]) {
        results.push(await runProgram([ neko.exePath, 'app', command, outfile ], options));
    }

    return results;
}

try {
    await neko.makeDir(path.join(dir, 'app', 'src'), { recursive: true });
    await neko.writeFile(path.join(dir, 'outside.js'), '');
    await neko.writeFile(path.join(dir, 'app', 'src', '..index.js'), 'console.log("Hello from ..index")');

    for (const [ manifest, message ] of [
        [ {}, `'${path.join('app', 'src', 'main.js')}' is missing` ],
        [ { main: 'src/missing.js' }, `'${path.join('app', 'src', 'missing.js')}' is missing` ],
        [ { main: 'src' }, 'not a regular file' ],
        [ { main: '../outside.js' }, 'is outside of' ],
        [ { main: '../app/src/..index.js' }, 'is outside of' ],
        [ { main: 'src/../../app/src/..index.js' }, 'is outside of' ],
        [ { main: '/../app/src/..index.js' }, 'is outside of' ],
        [ { main: '../app/C:/../src/..index.js' }, 'is outside of' ],
    ]) {
        for (const { status, stderr } of await build(manifest)) {
            assert.eq(status.exit_status, 1, `${JSON.stringify(manifest)} is refused`);
            assert.ok(stderr.includes(message), stderr);
        }
    }

    const names = [];

    for await (const { name } of await neko.readDir(dir)) {
        names.push(name);
    }

    assert.eq(names.sort().join(), 'app,home,outside.js', 'nothing was built');

    for (const main of [ './src/../src/..index.js', 'src//..index.js' ]) {
        for (const { status, stderr } of await build({ main })) {
            assert.eq(status.exit_status, 0, `${main}: ${stderr}`);
        }

        const { stdout, stderr } = await runProgram([ path.join(dir, `out${suffix}`) ], options);

        assert.eq(stdout, 'Hello from ..index', stderr);
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
