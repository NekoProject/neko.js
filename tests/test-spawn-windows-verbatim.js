import assert from 'neko:assert';
import path from 'neko:path';

const script = path.join(import.meta.dirname, 'helpers', 'print-args.js');
const arg = '"a b" c';

async function childArgs(options) {
    const proc = neko.spawn([ neko.exePath, 'run', script, arg ], { stdout: 'pipe', ...options });
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    assert.eq(status.exit_status, 0);

    return JSON.parse(stdout);
}

for (const windowsVerbatimArguments of [ undefined, null, false ]) {
    assert.equal(await childArgs({ windowsVerbatimArguments }), [ arg ], `${windowsVerbatimArguments}`);
}

const isWindows = navigator.userAgentData.platform === 'Windows';

assert.equal(await childArgs({ windowsVerbatimArguments: true }), isWindows ? [ 'a b', 'c' ] : [ arg ]);
