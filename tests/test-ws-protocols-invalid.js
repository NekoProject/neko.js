import assert from 'neko:assert';

// Subprotocols that are not tokens, or come twice, are refused before anything is sent. A line break
// in one would add a header to the handshake.

const invalid = [
    'a\r\nInjected: yes',
    'a\nInjected: yes',
    'a\rb',
    'a\0b',
    'a b',
    'a ',
    'a\tb',
    'a,b',
    'a/b',
    'a:b',
    'é',
    '',
    [ '' ],
    [ 'a', 'b\r\nInjected: yes' ],
    [ 'a', 'a' ],
    [ 'chat', 'Chat' ],
];

for (const protocols of invalid) {
    const name = JSON.stringify(protocols);

    for (const create of [
        () => new WebSocket('ws://127.0.0.1:1/', protocols),
        () => new WebSocket('ws://127.0.0.1:1/', { protocols }),
        () => new WebSocketStream('ws://127.0.0.1:1/', { protocols }),
    ]) {
        try {
            create();
        } catch (error) {
            assert.ok(error instanceof DOMException, `${name}: a DOMException`);
            assert.eq(error.name, 'SyntaxError', name);
            continue;
        }

        assert.fail(`${name} is taken: ${create}`);
    }
}
