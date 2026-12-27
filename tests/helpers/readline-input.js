import { createInterface } from 'neko:readline';


/**
 * Creates an interface whose input is typed with type(), as if it came from a terminal or a pipe.
 */
export function createTestInterface(options) {
    const encoder = new TextEncoder();
    let controller;
    const input = new ReadableStream({
        start(c) {
            controller = c;
        }
    });
    const rl = createInterface({ input, output: new WritableStream(), ...options });

    return { controller, input, rl, type: text => controller.enqueue(encoder.encode(text)) };
}

/**
 * Makes the test fail if a read never finishes, which would end it early otherwise. Returns a
 * function that stops the watch.
 */
export function watchReads() {
    const timer = setTimeout(() => {
        throw new Error('a read never finished');
    }, neko.env.TJS_GC_STRESS ? 100_000 : 10_000);

    return () => clearTimeout(timer);
}
