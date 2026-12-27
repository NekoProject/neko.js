/**
 * Sends text to an HTTP/1.1 server on 127.0.0.1 and returns what comes back until the server closes
 * the connection. So the last request in it should say 'Connection: close', if it is not to be refused.
 * Rejects if the signal is aborted before that.
 */
export async function rawHttp1(port, text, signal) {
    const connection = await neko.connect('tcp', '127.0.0.1', port);
    const { readable, writable } = await connection.opened;

    const decoder = new TextDecoder();
    let answer = '';

    await writable.getWriter().write(new TextEncoder().encode(text));

    const reader = readable.getReader();
    const aborted = new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));

    for (;;) {
        const { done, value } = await Promise.race([ reader.read(), aborted ]);

        if (done) {
            break;
        }

        answer += decoder.decode(value, { stream: true });
    }

    reader.releaseLock();
    connection.close();

    return answer;
}
