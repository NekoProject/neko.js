// Asks a server on 127.0.0.1 for a WebSocket and returns the head of its answer. `offers` are the values
// of Sec-WebSocket-Protocol headers, a line for each.
export async function wsHandshake(port, path, ...offers) {
    const connection = await neko.connect('tcp', '127.0.0.1', port);
    const { readable, writable } = await connection.opened;
    const reader = readable.getReader();
    const decoder = new TextDecoder();
    let answer = '';

    await writable.getWriter().write(new TextEncoder().encode([
        `GET ${path} HTTP/1.1`, 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', ...offers.map(offer => `Sec-WebSocket-Protocol: ${offer}`),
        '', '',
    ].join('\r\n')));

    while (!answer.includes('\r\n\r\n')) {
        const { done, value } = await reader.read();

        if (done) {
            break;
        }

        answer += decoder.decode(value, { stream: true });
    }

    connection.close();

    return answer.split('\r\n\r\n')[0];
}
