import { runProgram } from './run-program.js';


/**
 * Runs code with `neko eval` and from stdin, in the directory `cwd`. `args` are options for neko.
 * Returns what each of them printed: [ [ name, stdout, stderr ], … ].
 */
export async function evalCode(code, { cwd, args = [] }) {
    const evaluated = await runProgram([ neko.exePath, ...args, 'eval', code ], { cwd, stdin: 'ignore' });

    const proc = neko.spawn([ neko.exePath, ...args ], { cwd, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
    const writer = proc.stdin.getWriter();

    await writer.write(new TextEncoder().encode(code));
    await writer.close();

    const [ stdout, stderr ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

    return [
        [ 'neko eval', evaluated.stdout, evaluated.stderr ],
        [ 'code from stdin', stdout.trim(), stderr ],
    ];
}
