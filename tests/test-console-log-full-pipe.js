// neko.stdout and neko.stderr make their pipes non-blocking. console.log() and console.error() lost
// what did not fit into the pipe after that.
import assert from 'neko:assert';


const size = 1_000_000;

async function check(stream, code) {
    const proc = neko.spawn([ neko.exePath, 'eval', code ], { [stream]: 'pipe' });

    // Until the pipe is full.
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.eq((await proc[stream].text()).length, size + 1, code);
    assert.eq((await proc.wait()).exit_status, 0, code);
}

await Promise.all([
    check('stdout', `neko.stdout.isTerminal; console.log('x'.repeat(${size}))`),
    check('stdout', `console.clear(); console.log('x'.repeat(${size})); neko.exit(0)`),
    check('stderr', `neko.stderr.isTerminal; console.error('x'.repeat(${size}))`),
]);
