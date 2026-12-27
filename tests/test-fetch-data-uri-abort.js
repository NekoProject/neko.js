// fetch() of a data: URL heeds the signal like any other.
import assert from 'neko:assert';

const reason = new Error('mine');

async function rejection(promise, label) {
    try {
        await promise;
    } catch (e) {
        return e;
    }

    assert.fail(`${label}: should reject`);
}

// Already aborted.
{
    const signal = AbortSignal.abort(reason);

    assert.is(await rejection(fetch('data:,x', { signal }), 'init'), reason, 'signal in init');
    assert.is(await rejection(fetch(new Request('data:,x', { signal })), 'Request'), reason, 'signal of a Request');
}

// Aborted in the same tick.
{
    const ac = new AbortController();
    const p = fetch('data:,x', { signal: ac.signal });

    ac.abort(reason);
    assert.is(await rejection(p, 'same tick'), reason, 'same tick');
}

// The response is complete once it is there, so a later abort changes nothing.
{
    const ac = new AbortController();
    const r = await fetch('data:,x', { signal: ac.signal });

    ac.abort(reason);
    assert.eq(await r.text(), 'x', 'aborted after the response');
}
