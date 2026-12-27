// fetch() of a file: URL rejects with signal.reason when aborted before the
// response is there.
import assert from 'neko:assert';

const reason = new Error('mine');
const url = import.meta.url;

async function rejection(promise, label) {
    try {
        await promise;
    } catch (e) {
        return e;
    }

    assert.fail(`${label}: should reject`);
}

assert.eq((await fetch(url)).status, 200, 'not aborted');

const aborted = AbortSignal.abort(reason);

assert.is(await rejection(fetch(url, { signal: aborted }), 'already aborted'), reason, 'already aborted');

const ac = new AbortController();
const p = fetch(url, { signal: ac.signal });

ac.abort(reason);
assert.is(await rejection(p, 'while opening the file'), reason, 'while opening the file');
