import assert from 'neko:assert';

// Freeing an object that a FinalizationRegistry watches queues a job, also in a Worker that has
// stopped and doesn't run it any more. The Worker must end nevertheless. Here a GC frees the
// objects when libuv cancels the write of a connection that was closed just before the Worker.

const server = await neko.listen('tcp', '127.0.0.1', 0);
const { localPort } = await server.opened;

const script = `
    const registry = globalThis.registry = new FinalizationRegistry(() => {});
    const socket = await neko.connect('tcp', '127.0.0.1', ${localPort});
    const { writable } = await socket.opened;
    const writer = writable.getWriter();

    socket.closed.catch(() => {});
    writer.closed.catch(() => {});
    // More than fits in the buffers of the connection, which nobody reads from.
    writer.write(new Uint8Array(5e7)).catch(() => {});

    setTimeout(async () => {
        // A cycle, so that only a GC frees it.
        const garbage = {};

        garbage.self = garbage;
        registry.register(garbage, 1);

        writer.releaseLock();
        socket.close();
        self.close();

        // Once the microtasks of the above are done: a large string starts no GC itself, but
        // makes the next new object start one, which is the error of the canceled write.
        for (let i = 0; i < 30; i++) {
            await null;
        }

        globalThis.large = 'x'.repeat(4e7);
    }, 50);
`;
const proc = neko.spawn([
    neko.exePath, 'eval', `new Worker(URL.createObjectURL(new Blob([ ${JSON.stringify(script)} ])))`
], { stdout: 'inherit', stderr: 'inherit' });
const watchdog = setTimeout(() => proc.kill('SIGKILL'), 20_000);
const status = await proc.wait();

clearTimeout(watchdog);
server.close();
assert.eq(status.term_signal, null, 'exits by itself');
assert.eq(status.exit_status, 0);
