/**
 * Makes one stream of each kind. `written` is what the writable one got, once it is closed.
 */
export function makeStreams(name) {
    const { promise: written, resolve } = Promise.withResolvers();
    const chunks = [];

    const streams = {
        readable: ReadableStream.from([ `${name} 1`, `${name} 2` ]),
        writable: new WritableStream({
            write(chunk) {
                chunks.push(chunk);
            },
            close() {
                resolve(chunks);
            }
        }),
        transform: new TransformStream({
            transform(chunk, controller) {
                controller.enqueue(`${name} got ${chunk}`);
            }
        })
    };

    return { streams, written };
}

/**
 * Uses the copies of such streams, and returns what they produced.
 */
export async function useStreams({ readable, writable, transform }) {
    const read = await Array.fromAsync(readable);
    const [ transformed ] = await Promise.all([
        Array.fromAsync(transform.readable),
        write(transform.writable, [ 'c', 'd' ]),
        write(writable, [ 'a', 'b' ])
    ]);

    return { read, transformed };
}

async function write(writable, chunks) {
    const writer = writable.getWriter();

    for (const chunk of chunks) {
        await writer.write(chunk);
    }

    await writer.close();
}

/**
 * What a promise that has to be rejected is rejected with.
 */
export function errorOf(promise) {
    return promise.then(() => {
        throw new Error('the promise was fulfilled');
    }, error => error);
}
