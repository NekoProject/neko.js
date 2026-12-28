import assert from 'neko:assert';
import path from 'neko:path';


const entry = path.join(import.meta.dirname, '..', 'docker', 'entry.sh');

async function run(args, env) {
    const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'pipe', env: { ...neko.env, ...env } });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `${args.join(' ')}: ${stderr}`);

    return stdout;
}

if (navigator.userAgentData.platform !== 'Windows') {
    const help = await run([ neko.exePath, '--help' ]);
    const subcommands = help.split('Subcommands:\n')[1].match(/^ {2}\w+/gm).map(line => line.trim());

    assert.ok(subcommands.includes('run'), 'finds the subcommands in the help');

    const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-docker-entry-XXXXXX'));
    const env = { PATH: `${tmpDir}:${neko.env.PATH}` };

    try {
        await neko.writeFile(path.join(tmpDir, 'neko'), '#!/bin/sh\nprintf "<%s>" neko "$@"\n', { mode: 0o755 });

        for (const subcommand of subcommands) {
            const stdout = await run([ 'sh', entry, subcommand, 'an argument', '--option' ], env);

            assert.eq(stdout, `<neko><${subcommand}><an argument><--option>`);
        }

        assert.eq(await run([ 'sh', entry, '--version' ], env), '<neko><--version>');
        assert.eq(await run([ 'sh', entry, 'repl' ], env), '<neko>');
        assert.eq(await run([ 'sh', entry, 'printf', '%s', 'another program' ], env), 'another program');
    } finally {
        await neko.remove(tmpDir);
    }
}
