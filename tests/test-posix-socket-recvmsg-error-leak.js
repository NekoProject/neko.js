// recvmsg() fails whenever a non-blocking socket has no data, so a failure must not keep its buffers.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

// RSS can't tell a free from a leak under ASan, see test-wasm-validate-leak.js.
// neko:posix-socket is not available on Windows.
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

const { AF_INET, SOCK_DGRAM } = PosixSocket.defines;
const sock = new PosixSocket(AF_INET, SOCK_DGRAM, 0);

sock.bind(PosixSocket.createSockaddrIn('127.0.0.1', 0));
// Makes the socket non-blocking.
sock.poll({ read() {} });

function receiveNothing(times, ...sizes) {
    for (let i = 0; i < times; i++) {
        assert.throws(() => sock.recvmsg(...sizes), /Resource temporarily unavailable/);
    }
}

// Nothing is written to the buffers, so only small ones are sure to show up in the RSS when they leak.
const cases = {
    'data': [ 1024 ],
    'control': [ 1, 1024 ],
};

for (const [ name, sizes ] of Object.entries(cases)) {
    receiveNothing(1000, ...sizes);

    const before = await rssMiB();

    // 32 MiB if every one of them is kept.
    receiveNothing(32 * 1024, ...sizes);

    const growth = await rssMiB() - before;

    assert.ok(growth < 16, `${name}: RSS grew ${growth.toFixed(1)} MiB`);
}

sock.close();
