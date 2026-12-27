// Reads a stream to its end through a buffer of its own of `size` bytes, as text. At the
// end the buffer comes back.
export async function readByob(stream, size) {
    const reader = stream.getReader({ mode: 'byob' });
    const decoder = new TextDecoder();
    let text = '';
    let buffer = new ArrayBuffer(size);

    while (true) {
        const { value, done } = await reader.read(new Uint8Array(buffer));

        buffer = value.buffer;

        if (buffer.byteLength !== size) {
            throw new Error(`got a buffer of ${buffer.byteLength} bytes back`);
        }

        if (done) {
            return text;
        }

        text += decoder.decode(value, { stream: true });
    }
}
