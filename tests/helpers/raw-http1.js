/**
 * Sends text to an HTTP/1.1 server on 127.0.0.1 and returns what comes back until the server closes
 * the connection. So the last request in it should say 'Connection: close', if it is not to be refused.
 */
export async function rawHttp1(port, text) {
    const connection = await neko.connect('tcp', '127.0.0.1', port);
    const { readable, writable } = await connection.opened;
    const decoder = new TextDecoder();
    let answer = '';

    await writable.getWriter().write(new TextEncoder().encode(text));

    for await (const chunk of readable) {
        answer += decoder.decode(chunk, { stream: true });
    }

    connection.close();

    return answer;
}
