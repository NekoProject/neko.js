/**
 * Sends text to a server on 127.0.0.1, ends this side of the connection right away, and returns what comes back
 * until the server has ended its side too. Rejects if the connection is reset. Nothing is read before `beforeRead`,
 * if given, has resolved.
 */
export async function requestThenEnd(port, text, { tls = false, beforeRead } = {}) {
    const socket = await neko.connect(tls ? 'tls' : 'tcp', '127.0.0.1', port, tls ? { verifyPeer: false } : undefined);
    const { readable, writable } = await socket.opened;
    const writer = writable.getWriter();

    writer.write(new TextEncoder().encode(text));
    await writer.close();
    await beforeRead;

    const answer = await new Response(readable).text();

    socket.close();

    return answer;
}
