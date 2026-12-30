import assert from 'neko:assert';
import path from 'neko:path';

// Other processes use the same cookie jar, and lws does not wait for one that
// has it locked: a cookie it can't read is left out. It reads the cookies of a
// request twice, so the second time it may find some that it had not counted
// the first time. The request must be sent then, not fail.

const REQUESTS = neko.env.TJS_GC_STRESS ? 5 : 120;
const COOKIES = 20;

const jar = [ '# Netscape HTTP Cookie File' ];

for (let i = 0; i < REQUESTS; i++) {
    for (let j = 0; j < COOKIES; j++) {
        jar.push([ '127.0.0.1', 'FALSE', `/p${i}`, 'FALSE', 4102444800, `c${j}`, `v${i}-${j}` ].join('\t'));
    }
}

async function run(protocol) {
    const home = await neko.makeTempDir('neko-cookie-jar-XXXXXX');

    try {
        await neko.writeFile(path.join(home, 'cookies.txt'), `${jar.join('\n')}\n`);

        const args = [
            neko.exePath,
            'run',
            path.join(import.meta.dirname, 'helpers', 'cookie-jar-contended.js'),
            protocol,
            String(REQUESTS),
        ];
        const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'pipe', env: { ...neko.env, NEKO_HOME: home } });
        const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

        assert.eq(status.exit_status, 0, `child exited non-zero: ${stderr}`);

        const results = JSON.parse(stdout);
        const errors = results.filter(r => r.error).map(r => r.error);

        assert.eq(results.length, REQUESTS);
        assert.eq(errors, [], `${protocol}: no request fails`);

        results.forEach(({ cookie }, i) => {
            for (const c of cookie ? cookie.split('; ') : []) {
                assert.ok(new RegExp(`^c(\\d+)=v${i}-\\1$`).test(c), `${protocol}: ${c} is a cookie of /p${i}`);
            }
        });

        if (neko.env.SHOW) {
            const n = results.map(r => r.cookie ? r.cookie.split('; ').length : 0);

            console.log(`${protocol}: all ${n.filter(x => x === COOKIES).length}, some ${n.filter(x => x && x < COOKIES).length}, none ${n.filter(x => !x).length}`);
        }
    } finally {
        await neko.remove(home);
    }
}

await run('h2');
await run('http/1.1');
