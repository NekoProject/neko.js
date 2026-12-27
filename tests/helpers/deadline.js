// A signal that fails whatever is still going after `ms`, so that a hang fails
// the test by name. done() lets the test end: AbortSignal.timeout() would keep
// it running until then.
export function deadline(ms) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error(`still going after ${ms} ms`)), ms);

    return { signal: ac.signal, done: () => clearTimeout(timer) };
}
