// Writes `text` to the stream `writable` and reads the stream `readable`, if it gets them.
self.onmessage = async ({ data: { readable, writable, text } }) => {
    const [ read ] = await Promise.all([
        readable && new Response(readable).text(),
        writable && write(writable, text)
    ]);

    self.postMessage(read);
};

async function write(writable, text) {
    const writer = writable.getWriter();

    await writer.write(new TextEncoder().encode(text));
    await writer.close();
}
