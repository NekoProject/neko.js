// The server would listen on another address than the one that the program has checked.
import assert from 'neko:assert';

for (const listenIp of [ '0.0.0.0\0.internal', '127.0.0.1\0', '\0' ]) {
    assert.throws(() => neko.serve({ fetch: () => new Response(), listenIp }), /^TypeError: listenIp must be a string without null bytes$/);
}

// This ended the whole program.
assert.throws(() => neko.serve({ fetch: () => new Response(), listenIp: Symbol('ip') }), TypeError);
