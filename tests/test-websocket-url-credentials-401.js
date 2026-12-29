import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A WebSocket connects once more with the user name and password of its URL when the server
// answers with a 401 that asks for Basic. The caller only sees how that ends.

const basic = text => `Basic ${btoa(text)}`;

const requests = [];
let answer;

const server = await createScriptedH1Server(async conn => {
    requests.push(/^authorization: (.*)$/im.exec(await conn.head())?.[1] ?? null);
    await conn.write(answer);
});
const { host } = new URL(server.url);

function unauthorized(...challenges) {
    const lines = challenges.map(challenge => `WWW-Authenticate: ${challenge}\r\n`).join('');

    return `HTTP/1.1 401 Unauthorized\r\n${lines}Content-Length: 3\r\n\r\nout`;
}

// The requests that the server got.
async function connect(userinfo, options) {
    const { promise, resolve } = Promise.withResolvers();
    const events = [];
    const ws = new WebSocket(`ws://${userinfo}${host}/`, options);

    requests.length = 0;
    ws.onopen = () => events.push('open');
    ws.onerror = () => events.push('error');

    ws.onclose = event => {
        events.push(event.code);
        resolve();
    };

    await promise;
    assert.eq(events, [ 'error', 1006 ], 'one failure for the caller');

    return [ ...requests ];
}

try {
    answer = unauthorized('Basic realm="x"');
    assert.eq(await connect('user:password@'), [ null, basic('user:password') ], 'tried once with them');
    assert.eq(await connect('user@'), [ null, basic('user:') ], 'no password');
    assert.eq(await connect('us%40er:p%25%3A%C3%A9@'), [ null, basic('us@er:p%:\xc3\xa9') ], 'percent-encoded');
    assert.eq(await connect(''), [ null ], 'none in the URL');
    assert.eq(await connect('user:password@', { headers: { authorization: 'own' } }), [ 'own' ], 'own header');

    answer = unauthorized('Digest realm="x", basic realm="y"');
    assert.eq(await connect('user:password@'), [ null, basic('user:password') ], 'one of several schemes');

    answer = unauthorized('Digest realm="x"', 'Basic realm="y"');
    assert.eq(await connect('user:password@'), [ null, basic('user:password') ], 'in a header of its own');

    answer = unauthorized('Digest realm="basic"');
    assert.eq(await connect('user:password@'), [ null ], 'another scheme');

    answer = unauthorized();
    assert.eq(await connect('user:password@'), [ null ], 'no scheme');

    answer = unauthorized('Basic realm="x"').replace('401 Unauthorized', '403 Forbidden');
    assert.eq(await connect('user:password@'), [ null ], 'another status');
} finally {
    server.close();
}
