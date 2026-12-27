import assert from 'neko:assert';

// A new event handler takes the place of the old one among the listeners.
{
    const { signal } = new AbortController();
    const log = [];

    signal.onabort = () => log.push('old');
    signal.addEventListener('abort', () => log.push('listener'));
    signal.onabort = () => log.push('new');
    signal.dispatchEvent(new Event('abort'));
    assert.eq(log, [ 'new', 'listener' ]);
}

// An event that has not come to the handler yet calls the new one.
{
    const { signal } = new AbortController();
    const log = [];

    signal.addEventListener('abort', () => {
        signal.onabort = () => log.push('new');
    });
    signal.onabort = () => log.push('old');
    signal.dispatchEvent(new Event('abort'));
    assert.eq(log, [ 'new' ]);
}

// Without a handler there is nothing left to call.
{
    const { signal } = new AbortController();
    const log = [];

    signal.addEventListener('abort', () => {
        signal.onabort = null;
    });
    signal.onabort = () => log.push('handler');
    signal.dispatchEvent(new Event('abort'));
    assert.eq(log, []);
    assert.eq(signal.onabort, null);
}
