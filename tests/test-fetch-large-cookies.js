import assert from 'neko:assert';
import path from 'neko:path';

// All cookies of the jar go with a request, also if they are more than what
// libwebsockets has for the headers of a request over any protocol: 60 KB here.

const COOKIES = 60;
const home = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-large-cookies-XXXXXX'));

try {
    const jar = [ '# Netscape HTTP Cookie File' ];

    for (let i = 0; i < COOKIES; i++) {
        jar.push([ '127.0.0.1', 'FALSE', '/', 'FALSE', 4102444800, `c${i}`, `${i}-`.padEnd(1000, 'v') ].join('\t'));
    }

    await neko.writeFile(path.join(home, 'cookies.txt'), `${jar.join('\n')}\n`);

    const args = [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'large-cookies.js') ];
    const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'pipe', env: { ...neko.env, NEKO_HOME: home } });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `child exited non-zero: ${stderr}`);

    const all = Array.from({ length: COOKIES }, (_, i) => `c${i}=${i}`).sort();

    const result = JSON.parse(stdout);

    for (const protocol of [ 'HTTP/1.1', 'HTTP/2', 'HTTP/3' ]) {
        assert.eq(result[protocol]?.sort(), all, protocol);
    }
} finally {
    await neko.remove(home, { recursive: true });
}
