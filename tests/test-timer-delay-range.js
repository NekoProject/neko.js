// The global timers take delays from 1 to 2147483647 ms. Everything else counts as 1 ms.
import assert from 'neko:assert';

async function run(code) {
    const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe' });
    const watchdog = setTimeout(() => proc.kill('SIGKILL'), neko.env.TJS_GC_STRESS ? 60000 : 10000);
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    clearTimeout(watchdog);
    assert.eq(status.exit_status, 0, 'the program ends by itself');

    return stdout.trim();
}

assert.eq(await run('setTimeout(() => console.log("expired"), -1)'), 'expired', 'a negative delay on its own');

// They all wait 1 ms, so they fire in the order of the calls, and before the last one.
const delays = [ '1', '0', '-1', '-(2 ** 40)', '0.5', 'NaN', 'undefined', '"abc"', '2 ** 31', '2 ** 32 + 5000', 'Infinity', '-Infinity' ];
const names = await run(`
    const fired = [];
    ${delays.map(d => `setTimeout(() => fired.push(${JSON.stringify(d)}), ${d});`).join('\n')}
    setTimeout(() => console.log(JSON.stringify(fired)), 2);
`);

assert.equal(JSON.parse(names), delays);

// The longest delay that is taken as it is, for both functions.
const calls = [];
const timer = setTimeout(() => calls.push('timeout'), 2 ** 31 - 1);
const interval = setInterval(() => calls.push('interval'), 2 ** 31 - 1);
const signal = AbortSignal.timeout(2 ** 31);

await new Promise(resolve => {
    setTimeout(resolve, 50);
});
clearTimeout(timer);
clearInterval(interval);
assert.equal(calls, [], 'the maximum is not shortened');
assert.ok(!signal.aborted, 'AbortSignal.timeout() has no such limit');
