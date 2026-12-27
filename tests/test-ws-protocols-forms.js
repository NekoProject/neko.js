import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The subprotocols can be one string or any iterable, by themselves or in the options.

const requested = [];
const server = await createScriptedH1Server(async conn => {
    const lines = (await conn.head()).split('\r\n');

    requested.push(lines.find(line => line.startsWith('Sec-WebSocket-Protocol: '))?.split(': ')[1]);
    conn.close();
});

try {
    for (const [ protocols, expected ] of [
        [ undefined, undefined ],
        [ null, undefined ],
        [ [], undefined ],
        [ {}, undefined ],
        [ 'a', 'a' ],
        [ [ 'a', 'b' ], 'a,b' ],
        [ new Set([ 'a', 'b' ]), 'a,b' ],
        [ { protocols: 'a' }, 'a' ],
        [ { protocols: [ 'a', 'b' ] }, 'a,b' ],
        [ '!#$%&\'*+-.^_`|~0aZ', '!#$%&\'*+-.^_`|~0aZ' ],
    ]) {
        const ws = new WebSocket(server.url.replace('http', 'ws'), protocols);

        await new Promise(resolve => ws.addEventListener('close', resolve));
        assert.eq(requested.pop(), expected, JSON.stringify(protocols));
    }
} finally {
    server.close();
}
