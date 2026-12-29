// Raw keep-alive HTTP/1.1 server answering each request with "ok <path>" after
// delayFor(path) ms. Counts the connections it accepts and the paths it sees.
// The response to /stream never ends. Each also waits for beforeReply(), if
// given.
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function startDelayedServer(delayFor, beforeReply) {
    const server = await tjs.listen('tcp', '127.0.0.1', 0);
    const { readable, localPort } = await server.opened;
    const state = { connections: 0, paths: [] };
    const conns = [];

    (async () => {
        const reader = readable.getReader();

        while (true) {
            let accepted;

            try {
                accepted = await reader.read();
            } catch {
                break;
            }

            if (accepted.done) {
                break;
            }

            state.connections++;
            conns.push(accepted.value);
            handleConnection(accepted.value, state, delayFor, beforeReply);
        }
    })();

    // Also ends the connections that the client keeps open for a while.
    const close = async () => {
        conns.forEach(conn => conn.close());
        await server.close();
    };

    return { base: `http://127.0.0.1:${localPort}`, state, close };
}

async function handleConnection(conn, state, delayFor, beforeReply) {
    const { readable, writable } = await conn.opened;
    const reader = readable.getReader();
    const writer = writable.getWriter();
    let buf = '';

    try {
        while (true) {
            const { value, done } = await reader.read();

            if (done) {
                break;
            }

            buf += decoder.decode(value, { stream: true });

            let idx;

            while ((idx = buf.indexOf('\r\n\r\n')) !== -1) {
                const path = buf.slice(0, idx).split(' ')[1];

                buf = buf.slice(idx + 4);
                state.paths.push(path);
                await new Promise(r => setTimeout(r, delayFor(path)));
                await beforeReply?.();

                if (path === '/stream') {
                    await writer.write(encoder.encode('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\npart\r\n'));
                    continue;
                }

                const body = `ok ${path}`;

                await writer.write(encoder.encode(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\n\r\n${body}`));
            }
        }
    } catch {
        // The client went away.
    }

    conn.close();
}

const WATCHDOG_MS = tjs.env.TJS_GC_STRESS ? 60_000 : 5_000;

// Settle in time, or fail: a hang must fail the test, not time out the suite.
export async function withWatchdog(promise, what) {
    let timer;
    const watchdog = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what}: never settled`)), WATCHDOG_MS);
    });

    try {
        return await Promise.race([ promise, watchdog ]);
    } finally {
        clearTimeout(timer);
    }
}
