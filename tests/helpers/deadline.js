// A signal that fails whatever is still going after `ms`, so that a hang fails
// the test by name. Unlike AbortSignal.timeout(), it keeps the test running until
// then, or until done(): with nothing else to wait for, the test would end early
// and pass.
export function deadline(ms) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error(`still going after ${ms} ms`)), ms);

    return { signal: ac.signal, done: () => clearTimeout(timer) };
}
