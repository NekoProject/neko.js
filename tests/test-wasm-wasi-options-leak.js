// The arguments, environment and directories that a WASI object gives an instance are freed
// again, also if its module is instantiated many times (NJS-391).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// RSS can't tell a free from a leak under ASan, see test-wasm-validate-leak.js. Windows
// has no portable RSS source here.
if (navigator.userAgentData.platform === 'Windows' || neko.env.ASAN_OPTIONS || neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

async function rssMiB() {
    neko.engine.gc.run();

    if (navigator.userAgentData.platform === 'Linux') {
        const status = new TextDecoder().decode(await neko.readFile('/proc/self/status'));

        return parseInt(status.match(/^VmRSS:\s+(\d+)\s+kB/m)[1], 10) / 1024;
    }

    const proc = neko.spawn([ 'ps', '-o', 'rss=', '-p', String(neko.pid) ], { stdout: 'pipe' });
    const [ out ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

    return parseInt(out.trim(), 10) / 1024;
}

// Only a module that imports a WASI function gets the options.
// (module (import "wasi_snapshot_preview1" "proc_exit" (func (param i32)))
//         (memory (export "memory") 1))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 1, 127, 0,
    2, 36, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 9, 112, 114, 111, 99, 95, 101, 120, 105, 116, 0, 0,
    5, 3, 1, 0, 1,
    7, 10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0,
]));
const text = 'a'.repeat(1024 * 1024);
const cases = {
    args: [ text ],
    env: { NAME: text },
    preopens: { [`/${text}`]: import.meta.dirname },
};

for (const [ name, value ] of Object.entries(cases)) {
    const imports = new WASI({ version: 'wasi_snapshot_preview1', [name]: value }).getImportObject();
    const instantiate = times => {
        for (let i = 0; i < times; i++) {
            new WebAssembly.Instance(module, imports);
        }
    };

    instantiate(8);

    const before = await rssMiB();

    instantiate(64);

    const growth = await rssMiB() - before;

    assert.ok(growth < 32, `${name}: RSS grew ${growth.toFixed(1)} MiB over 64 instances`);
}
