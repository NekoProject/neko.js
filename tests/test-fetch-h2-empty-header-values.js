import assert from 'neko:assert';
import { createScriptedH2Server, data, headers, literal } from './helpers/scripted-h2-server.js';

// Empty headers over HTTP/2, and several lines of a header that libwebsockets knows,
// which are joined like over HTTP/1.1.

const answers = [ [ '' ], [ '', 'b' ], [ 'a', '' ], [ 'a', 'b' ] ];
const server = await createScriptedH2Server({
    onRequest: ({ n, conn, sid }) => conn.send(
        headers(sid, answers[n - 1].flatMap(value => [ literal('vary', value), literal('x-test', value) ])),
        data(sid, 'ok'),
    ),
});

try {
    for (const values of answers) {
        const response = await fetch(server.url, { allowInsecure: true });

        assert.eq(await response.text(), 'ok');

        for (const name of [ 'vary', 'x-test' ]) {
            assert.eq(response.headers.get(name), values.join(', '), `${name}: ${JSON.stringify(values)}`);
        }
    }
} finally {
    server.close();
}
