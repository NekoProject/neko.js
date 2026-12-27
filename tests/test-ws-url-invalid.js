import assert from 'neko:assert';

// Only ws:, wss:, http: and https: URLs name a WebSocket. Any other must not be
// taken for one: the path of 'x:a b://host/a b' keeps its spaces.

for (const url of [ '/a', 'ws://a b/', 'ftp://127.0.0.1/', 'x:a b://127.0.0.1/a b HTTP/1.1' ]) {
    for (const Class of [ WebSocket, WebSocketStream ]) {
        let error;

        try {
            new Class(url);
        } catch (e) {
            error = e;
        }

        assert.ok(error instanceof DOMException, `${Class.name}, '${url}' throws a DOMException (${error})`);
        assert.eq(error.name, 'SyntaxError', `${Class.name}, '${url}' is a SyntaxError`);
    }
}
