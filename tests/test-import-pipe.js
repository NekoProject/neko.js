import assert from 'neko:assert';


const code = 'const { path, value } = await import("/dev/stdin"); console.log(typeof path, value)';
const module = 'export const path = import.meta.path; export const value = 42';

if (navigator.userAgentData.platform !== 'Windows') {
    // neko.spawn() makes its pipes from sockets, which /dev/stdin can't open.
    const proc = neko.spawn([ 'sh', '-c', 'printf %s "$2" | "$0" eval "$1"', neko.exePath, code, module ], {
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [ stdout, stderr, status ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

    assert.eq(status.exit_status, 0, stderr);
    assert.eq(stdout.trim(), 'string 42');
}
