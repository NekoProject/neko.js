import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A URL with a user name and password can lead to a redirect. A relative Location takes
// them over, and any other may name some, as long as it is about the same origin.

const requests = [];
let location;

async function script(conn) {
    for (let head; (head = await conn.head()) !== undefined;) {
        const path = head.split(' ')[1];
        const authorization = /^authorization: Basic (.*)$/im.exec(head)?.[1];

        requests.push([ path, authorization ? atob(authorization) : null ]);

        if (path === '/start') {
            conn.write(`HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`);
        } else if (path === '/secret' && !authorization) {
            conn.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n');
        } else {
            conn.write('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok');
        }
    }
}

const server = await createScriptedH1Server(script);
const other = await createScriptedH1Server(script);
const { host } = new URL(server.url);
const { host: otherHost } = new URL(other.url);

async function send(url) {
    const xhr = new XMLHttpRequest();

    requests.length = 0;
    await new Promise(resolve => {
        xhr.onloadend = resolve;
        xhr.open('GET', url);
        xhr.timeout = 5000;
        xhr.send();
    });

    return xhr.status;
}

try {
    location = '/end';
    assert.eq(await send(`http://user:pass@${host}/start`), 200, 'a relative Location');
    assert.eq(requests, [ [ '/start', null ], [ '/end', null ] ], 'they are not sent unless asked for');

    location = '/secret';
    assert.eq(await send(`http://user:pass@${host}/start`), 200, 'asked for after the redirect');
    assert.eq(requests, [ [ '/start', null ], [ '/secret', null ], [ '/secret', 'user:pass' ] ]);

    location = `http://a:b@${host}/secret`;
    assert.eq(await send(`http://${host}/start`), 200, 'given by the Location');
    assert.eq(requests.at(-1), [ '/secret', 'a:b' ]);

    location = `http://a:b@${otherHost}/end`;
    assert.eq(await send(`http://user:pass@${host}/start`), 0, 'another origin');
    assert.eq(requests, [ [ '/start', null ] ]);

    location = `http://${otherHost}/secret`;
    assert.eq(await send(`http://user:pass@${host}/start`), 401, 'another origin does not get them');
    assert.eq(requests, [ [ '/start', null ], [ '/secret', null ] ]);
} finally {
    server.close();
    other.close();
}
