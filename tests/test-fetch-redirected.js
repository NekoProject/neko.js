import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// Response.redirected tells whether a redirect was followed on the way to the
// response, wherever it led. A clone tells the same.

const locations = { '/start': '/end', '/two-hops': '/start', '/no-location': null };
let looped = false;
const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];
        let location = locations[path];

        // Leads back to the URL it was asked for.
        if (path === '/loop' && !looped) {
            looped = true;
            location = '/loop';
        }

        if (location === undefined) {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
        } else {
            conn.write(`HTTP/1.1 302 Found\r\nContent-Length: 0\r\n${location ? `Location: ${location}\r\n` : ''}\r\n`);
        }
    }
});

async function redirected(path, init) {
    const response = await fetch(new URL(path, server.url), init);
    const clone = response.clone();

    await Promise.all([ response.text(), clone.text() ]);
    assert.eq(clone.redirected, response.redirected, `${path}: the clone`);

    return response.redirected;
}

try {
    assert.eq(await redirected('/end'), false, 'asked for directly');
    assert.eq(await redirected('/start'), true, 'one redirect');
    assert.eq(await redirected('/two-hops'), true, 'two redirects');
    assert.eq(await redirected('/loop'), true, 'to the same URL');
    assert.eq(await redirected('/no-location'), false, 'a redirect that leads nowhere');
    assert.eq(await redirected('/start', { redirect: 'manual' }), false, 'a redirect not followed');
} finally {
    server.close();
}

const own = new Response(null, { redirected: true });

assert.eq(own.redirected, false, 'not an option of the constructor');
assert.throws(() => {
    own.redirected = true;
}, TypeError, 'read-only');
assert.eq((await fetch('data:,x')).redirected, false, 'data: URL');
