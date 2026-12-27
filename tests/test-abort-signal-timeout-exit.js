import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The timer of AbortSignal.timeout() does not keep a program running, even when
// something listens to the signal.

const TIMEOUT_MS = 20_000;

const programs = {
    'nothing listens': `AbortSignal.timeout(${TIMEOUT_MS})`,
    'a listener': `AbortSignal.timeout(${TIMEOUT_MS}).addEventListener('abort', () => console.log('aborted'))`,
    'AbortSignal.any()': `AbortSignal.any([ AbortSignal.timeout(${TIMEOUT_MS}) ]).onabort = () => console.log('aborted')`,
    'a finished fetch()': `await fetch('data:,x', { signal: AbortSignal.timeout(${TIMEOUT_MS}) })`,
};

await Promise.all(Object.entries(programs).map(async ([ name, code ]) => {
    const start = performance.now();
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `${code}; console.log('done')` ]);
    const elapsed = performance.now() - start;

    assert.eq(status.exit_status, 0, `${name}: ${stderr}`);
    assert.eq(stdout, 'done', name);
    assert.ok(elapsed < TIMEOUT_MS, `${name}: exits before the timeout (${Math.round(elapsed)} ms)`);
}));
