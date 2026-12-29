// The resolver would look up what is before the null byte.
import assert from 'neko:assert';

for (const host of [ '127.0.0.1\0.trusted.example', 'localhost\0.trusted.example', 'localhost\0', '\0' ]) {
    const error = await neko.lookup(host).then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${JSON.stringify(host)}: ${error}`);
}
