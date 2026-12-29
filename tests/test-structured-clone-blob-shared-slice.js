import assert from 'neko:assert';

// Many Blobs that contain the same slice share its memory, also after they were cloned.

// See test-wasm-validate-leak.js.
if (navigator.userAgentData.platform === 'Windows' || neko.env.ASAN_OPTIONS || neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const MiB = 1024 * 1024;
const COUNT = 100;

async function rssMiB() {
    if (navigator.userAgentData.platform === 'Linux') {
        const status = new TextDecoder().decode(await neko.readFile('/proc/self/status'));

        return parseInt(status.match(/^VmRSS:\s+(\d+)\s+kB/m)[1], 10) / 1024;
    }

    const proc = neko.spawn([ 'ps', '-o', 'rss=', '-p', String(neko.pid) ], { stdout: 'pipe' });
    const [ out ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

    return parseInt(out.trim(), 10) / 1024;
}

async function post(value) {
    const { port1, port2 } = new MessageChannel();
    const received = new Promise(resolve => {
        port2.onmessage = event => resolve(event.data);
    });

    port1.postMessage(value);

    const copy = await received;

    port1.close();
    port2.close();

    return copy;
}

const big = new Blob([ new Uint8Array(4 * MiB).fill(120) ]);

/** A slice of 1 MiB of its own, so that no case has the copy of another one. */
const makeSlice = () => big.slice(1, 1 + MiB);
const inEach = (slice, wrap) => Array.from({ length: COUNT }, (_, i) => wrap(slice, String(i)));

const cases = {
    'structuredClone() of many Blobs': [ inEach(makeSlice(), (slice, i) => new Blob([ slice, i ])), structuredClone ],
    'postMessage() of many Blobs': [ inEach(makeSlice(), (slice, i) => new Blob([ slice, i ])), post ],
    'many Files': [ inEach(makeSlice(), (slice, i) => new File([ slice ], i)), structuredClone ],
    'one Blob with the slice many times': [ [ new Blob(Array(COUNT).fill(makeSlice())) ], structuredClone ],
    'slices of a Blob with the slice': [
        inEach(new Blob([ makeSlice(), 'x' ]), (blob, i) => new Blob([ blob.slice(0), i ])), structuredClone
    ],
};

for (const [ name, [ blobs, clone ] ] of Object.entries(cases)) {
    const before = await rssMiB();
    const { size } = blobs.at(-1);
    const end = await (await clone(blobs)).at(-1).slice(-3).text();

    neko.engine.gc.run();

    const growth = await rssMiB() - before;

    assert.eq(blobs.at(-1).size, size, `${name}: size`);
    assert.eq(await blobs.at(-1).slice(-3).text(), end, `${name}: content`);
    assert.ok(growth < COUNT / 2, `${name}: grew ${growth.toFixed(1)} MiB`);
}
