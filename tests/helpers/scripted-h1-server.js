// A plain TCP server whose every connection is handled by `script`, byte for
// byte, so tests can answer in ways neko.serve never does.
//
// script(conn, n): n counts the connections from 1. conn has
//   head()    the next request's head as text, undefined once the client is gone
//   body(n)   takes n bytes of a request body, resolves to the count it got
//   write(s)  sends text
//   close()   closes the connection; with request bytes unread that resets it

const enc = new TextEncoder();
const dec = new TextDecoder();

function connection({ readable, writable }, socket) {
    const reader = readable.getReader();
    const writer = writable.getWriter();
    let buf = new Uint8Array(0);

    async function more() {
        const { value, done } = await reader.read().catch(() => ({ done: true }));

        if (done) {
            return false;
        }

        const merged = new Uint8Array(buf.length + value.length);

        merged.set(buf);
        merged.set(value, buf.length);
        buf = merged;

        return true;
    }

    return {
        async head() {
            let end;

            while ((end = dec.decode(buf).indexOf('\r\n\r\n')) === -1) {
                if (!await more()) {
                    return undefined;
                }
            }

            const head = dec.decode(buf.subarray(0, end));

            buf = buf.subarray(end + 4);

            return head;
        },
        async body(n) {
            let got = 0;

            while (got < n) {
                if (buf.length === 0 && !await more()) {
                    break;
                }

                const take = Math.min(buf.length, n - got);

                buf = buf.subarray(take);
                got += take;
            }

            return got;
        },
        write: s => writer.write(enc.encode(s)).catch(() => {}),
        close: () => socket.close(),
    };
}

export async function createScriptedH1Server(script) {
    const server = await neko.listen('tcp', '127.0.0.1', 0);
    const { readable, localPort } = await server.opened;
    const sockets = [];

    (async () => {
        let n = 0;

        for await (const socket of readable) {
            sockets.push(socket);
            socket.opened.then(streams => script(connection(streams, socket), ++n)).catch(() => {});
        }
    })().catch(() => {});

    return {
        url: `http://127.0.0.1:${localPort}/`,
        close: () => [ server, ...sockets ].forEach(s => s.close()),
    };
}
