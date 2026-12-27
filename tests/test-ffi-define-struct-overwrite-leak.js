import assert from 'neko:assert';
import { FFI } from './helpers/ffi.js';

// Packing into the same buffer again replaces the addresses in it, and whatever only the
// old ones pointed at can go.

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

const { defineStruct } = FFI;
const text = 'a'.repeat(64 * 1024);
const named = defineStruct([ [ 'id', 'u32' ], [ 'name', 'cstring' ] ]);
const cases = {
    'cstring': [ named, { id: 1, name: text } ],
    'array': [
        // The elements keep the string alive.
        defineStruct([ [ 'data', [ 'cstring' ] ], [ 'length', 'u32', { lengthOf: 'data' } ] ]),
        { data: [ text ] },
    ],
    'counted string': [
        defineStruct([ [ 'length', 'u32', { lengthOf: 'data' } ], [ 'data', 'cstring' ] ]),
        { data: text },
    ],
    'nested struct': [ defineStruct([ [ 'inner', named ] ]), { inner: { id: 1, name: text } } ],
    'struct pointer': [
        defineStruct([ [ 'inner', named, { asPointer: true } ] ]),
        { inner: { id: 1, name: text } },
    ],
};

for (const [ name, [ struct, value ] ] of Object.entries(cases)) {
    const buf = new Uint8Array(struct.size * 2);
    const pack = times => {
        for (let i = 0; i < times; i++) {
            struct.packListInto([ value ], buf, struct.size);
        }
    };

    pack(20);

    const before = await rssMiB();

    // 32 MiB if every one of them is kept.
    pack(512);

    const growth = await rssMiB() - before;

    assert.ok(growth < 16, `${name}: RSS grew ${growth.toFixed(1)} MiB`);
}
