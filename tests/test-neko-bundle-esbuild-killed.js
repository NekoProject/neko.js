// `neko bundle` fails when a signal terminates esbuild, whose exit code is 0 then.

import assert from 'neko:assert';
import path from 'neko:path';

import pkg from '../package.json' with { type: 'json' };
import { runProgram } from './helpers/run-program.js';

// Windows can't run a shell script as esbuild.exe, and has an exit code for a killed process.
if (navigator.userAgentData.platform !== 'Windows') {
    const home = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-bundle-killed-XXXXXX'));
    const cacheDir = path.join(home, 'esbuild', pkg.dependencies.esbuild);

    try {
        await neko.makeDir(cacheDir, { recursive: true });

        for (const signal of [ 'TERM', 'KILL' ]) {
            const esbuild = path.join(cacheDir, 'esbuild');

            await neko.writeFile(esbuild, `#!/bin/sh\nkill -${signal} $$\n`);
            await neko.chmod(esbuild, 0o755);

            const { status, stderr } = await runProgram([
                neko.exePath, 'bundle', path.join(import.meta.dirname, 'helpers', 'bundle-input.js'), path.join(home, 'out.js')
            ], { env: { NEKO_HOME: home } });

            assert.eq(status.exit_status, 1, `fails after SIG${signal}`);
            assert.ok(stderr.includes(`esbuild was terminated by SIG${signal}`), stderr);
        }
    } finally {
        await neko.remove(home, { recursive: true });
    }
}
