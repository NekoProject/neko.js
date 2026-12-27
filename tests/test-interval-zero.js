// An interval below 1 ms, given or omitted, repeats every 1 ms until it is cleared.
import assert from 'neko:assert';

// In a process of its own: an interval that does not repeat lets the program end early.
const code = `
    for (const [ name, ...args ] of [ [ 'omitted' ], [ 'undefined', undefined ], [ 'zero', 0 ], [ 'fraction', 0.5 ],
        [ 'NaN', NaN ], [ 'negative', -5 ] ]) {
        let n = 0;
        const id = setInterval(() => {
            if (++n === 3) {
                clearInterval(id);
                console.log(name);
            }
        }, ...args);
    }
`;
const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe' });
const watchdog = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 60000 : 10000);
const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

clearTimeout(watchdog);
assert.eq(status.exit_status, 0, 'exits once every interval is cleared');
assert.equal(stdout.trim().split('\n').sort(), [ 'NaN', 'fraction', 'negative', 'omitted', 'undefined', 'zero' ]);
