import assert from 'neko:assert';
import path from 'neko:path';

// A process that stores a cookie writes the whole cookie jar again, while
// others read it. They must always find a complete jar. That is also so when
// the jar is locked at that moment: then the new cookie is not stored, but the
// one it was to replace stays.

const ANSWERS = neko.env.TJS_GC_STRESS ? 10 : 400;
const NAMES = [ 'a', 'b', 'c' ];

const home = await neko.makeTempDir('neko-cookie-jar-XXXXXX');
const jar = path.join(home, 'cookies.txt');
const readJar = async () => new TextDecoder().decode(await neko.readFile(jar));

try {
    const lines = NAMES.map(name => [ '127.0.0.1', 'FALSE', '/', 'FALSE', 4102444800, name, '1' ].join('\t'));

    await neko.writeFile(jar, `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`);

    const args = [
        neko.exePath,
        'run',
        path.join(import.meta.dirname, 'helpers', 'cookie-jar-rewrite.js'),
        String(ANSWERS),
    ];
    const proc = neko.spawn(args, { env: { ...neko.env, NEKO_HOME: home }, stdout: 'ignore', stderr: 'pipe' });
    let running = true;
    const ended = Promise.all([ proc.wait(), proc.stderr.text() ]).finally(() => {
        running = false;
    });
    const problems = {};
    let reads = 0;

    for (; running; reads++) {
        let problem;

        try {
            const text = await readJar();
            const missing = NAMES.filter(name => !text.includes(`\t${name}\t`));

            problem = missing.length ? `without ${missing}` : null;
        } catch (e) {
            problem = e.code;
        }

        if (problem) {
            problems[problem] = (problems[problem] ?? 0) + 1;
        }
    }

    const [ status, stderr ] = await ended;

    assert.eq(status.exit_status, 0, `child exited non-zero: ${stderr}`);
    assert.eq(JSON.stringify(problems), '{}', `the jar is complete each of the ${reads} times it is read`);
    assert.ok((await readJar()).includes('\ta\t2'), 'the new cookie was stored at least once');

    if (neko.env.SHOW) {
        console.log(`${reads} reads`);
    }
} finally {
    await neko.remove(home);
}
