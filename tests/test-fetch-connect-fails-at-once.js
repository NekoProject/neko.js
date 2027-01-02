// A TCP connection to the broadcast address is refused by the system itself, at
// once. The reason must be that, not a guess about DNS. On Windows, it was only
// `Unable to connect`.
import assert from 'neko:assert';

const error = await fetch('http://255.255.255.255/', { signal: AbortSignal.timeout(5000) }).catch(e => e);

assert.ok(error instanceof TypeError, `a TypeError: ${error}`);
assert.ok(
    /^Network request failed: conn fail: [A-Z]+: 255\.255\.255\.255:80$/.test(error.message),
    `with a reason: ${error.message}`,
);
assert.ok(!/dns|nameserver/i.test(error.message), `that is not DNS: ${error.message}`);
