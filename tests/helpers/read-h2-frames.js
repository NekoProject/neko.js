// The frames that arrive on an HTTP/2 connection, as { type, flags, sid, payload }. What is read after the
// last whole frame is lost when the loop over them ends.

export async function* readH2Frames(readable) {
    let rest = new Uint8Array(0);

    for await (const chunk of readable) {
        const buf = new Uint8Array(rest.length + chunk.length);

        buf.set(rest);
        buf.set(chunk, rest.length);

        const view = new DataView(buf.buffer);
        let at = 0;

        for (let len; at + 9 <= buf.length && at + 9 + (len = view.getUint32(at) >>> 8) <= buf.length; at += 9 + len) {
            yield {
                type: buf[at + 3],
                flags: buf[at + 4],
                sid: view.getUint32(at + 5),
                payload: buf.subarray(at + 9, at + 9 + len),
            };
        }

        rest = buf.slice(at);
    }
}
