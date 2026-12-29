import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The type of blob() with several values of Content-Type.
// https://fetch.spec.whatwg.org/#concept-header-extract-mime-type

const cases = [
    // The last valid value counts.
    [ [ 'text/plain', 'image/png' ], 'image/png' ],
    [ [ 'text/plain, image/png' ], 'image/png' ],
    [ [ 'text/plain; x=a', 'bogus' ], 'text/plain;x=a' ],
    [ [ 'text/plain; x=a', '*/*' ], 'text/plain;x=a' ],
    [ [ 'bogus', '*/*' ], '' ],
    // It takes over the charset of the values before it that have the same type.
    [ [ 'text/plain;charset=gbk', 'text/plain' ], 'text/plain;charset=gbk' ],
    [ [ 'text/plain;charset=gbk', 'TEXT/PLAIN;x=a' ], 'text/plain;x=a;charset=gbk' ],
    [ [ 'text/plain;charset=gbk', 'bogus', '*/*', 'text/plain' ], 'text/plain;charset=gbk' ],
    [ [ 'text/plain;charset=a', 'text/plain;charset=b' ], 'text/plain;charset=b' ],
    // The first of these values decides, also if a later one has another charset.
    [ [ 'text/plain;charset=a', 'text/plain;charset=b', 'text/plain' ], 'text/plain;charset=a' ],
    [ [ 'text/plain', 'text/plain;charset=b', 'text/plain' ], 'text/plain' ],
    [ [ 'text/plain;charset=a', 'text/html', 'text/plain' ], 'text/plain' ],
    // A comma within quotes belongs to the value, up to the end without a closing quote.
    [ [ 'text/plain;x="a,b"', 'bogus' ], 'text/plain;x="a,b"' ],
    [ [ 'text/plain;x="\\",image/png"' ], 'text/plain;x="\\",image/png"' ],
    [ [ 'text/plain;x="a', 'image/png' ], 'text/plain;x="a, image/png"' ],
];

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        const [ values ] = cases[head.split(' ')[1].slice(1)];
        const headers = values.map(value => `Content-Type: ${value}\r\n`).join('');

        conn.write(`HTTP/1.1 200 OK\r\n${headers}Content-Length: 3\r\n\r\nabc`);
    }
});

try {
    for (const [ i, [ values, expected ] ] of cases.entries()) {
        const label = JSON.stringify(values);
        const headers = new Headers();

        for (const value of values) {
            headers.append('Content-Type', value);
        }

        const request = new Request('http://localhost/', { method: 'POST', body: 'abc', headers });
        const received = await fetch(new URL(String(i), server.url));

        assert.eq((await new Response('abc', { headers }).blob()).type, expected, `Response: ${label}`);
        assert.eq((await request.blob()).type, expected, `Request: ${label}`);
        assert.eq((await received.blob()).type, expected, `fetch(): ${label}`);
    }
} finally {
    server.close();
}
