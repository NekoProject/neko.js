// With returnOnExit: false, proc_exit() ends the process whichever way the module was called,
// and not only by start() (NJS-470).
import assert from 'neko:assert';
import path from 'neko:path';

const helper = path.join(import.meta.dirname, 'helpers', 'wasi-exit.js');

async function check(way, returnOnExit, code, output) {
    const args = [ neko.exePath, 'run', helper, way, `${returnOnExit}` ];
    const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'inherit' });
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);
    // WAMR prints a warning there for a module that is neither a command nor a reactor.
    const lines = stdout.split('\n').filter(line => line && !line.includes('warning:'));
    const what = `${way}, returnOnExit: ${returnOnExit}`;

    assert.eq(status.term_signal, null, `${what}: not ended by a signal`);
    assert.eq(status.exit_status, code, `${what}: exit code`);
    assert.eq(lines.join(' '), output, `${what}: output`);
}

const throwing = [
    'export', 'table', 'initialize', 'start function', 'callback', 'other instance', 'from JS', 'wrapped',
];

await Promise.all([
    ...[ ...throwing, 'start', 'start callback' ].map(way => check(way, false, 3, '')),
    ...throwing.map(way => check(way, true, 0, 'RuntimeError end')),
]);
