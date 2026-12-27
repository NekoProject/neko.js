// The bytes of a gzip member with the given text, and what several of them make, as
// `cat a.gz b.gz` does.

export async function gzip(text) {
    const stream = new Blob([ text ]).stream().pipeThrough(new CompressionStream('gzip'));

    return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function concat(...parts) {
    const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
    let offset = 0;

    for (const part of parts) {
        all.set(part, offset);
        offset += part.length;
    }

    return all;
}
