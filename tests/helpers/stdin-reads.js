const decoder = new TextDecoder();

async function read(reader) {
    const { value, done } = await reader.read();

    return done ? null : decoder.decode(value);
}

const modes = {
    // Two reads that wait at the same time.
    async concurrent() {
        const reader = neko.stdin.getReader();
        const reads = [ read(reader), read(reader) ];

        console.log(`first: ${await reads[0]}`);
        console.log(`second: ${await reads[1]}`);
        reader.releaseLock();
    },

    // A read that gives up, and another reader after it.
    async release() {
        const reader = neko.stdin.getReader();
        const abandoned = reader.read().catch(error => console.log(error.name));

        await new Promise(resolve => setTimeout(resolve, 10));
        reader.releaseLock();
        await abandoned;

        const next = neko.stdin.getReader();
        const line = read(next);

        // Has no lock to release anymore.
        reader.releaseLock();
        console.log('waiting');
        console.log(`first: ${await line}`);

        next.read().catch(() => {});
        next.releaseLock();
    },

    async cancel() {
        await neko.stdin.cancel();
        console.log('waiting');

        const reader = neko.stdin.getReader();

        console.log(`first: ${await read(reader)}`);
        reader.releaseLock();
    },

    async cancelReader() {
        const cancelled = neko.stdin.getReader();

        console.log(`locked: ${neko.stdin.locked}`);
        await cancelled.cancel();
        cancelled.releaseLock();
        console.log(`locked: ${neko.stdin.locked}`);

        const reader = neko.stdin.getReader();

        console.log(`first: ${await read(reader)}`);
        reader.releaseLock();
    },
};

await modes[neko.args.at(-1)]();
