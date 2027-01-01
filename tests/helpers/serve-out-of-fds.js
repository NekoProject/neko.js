// Opens files until no descriptor is left, then prints what neko.serve() throws.
const serve = () => neko.serve({ listenIp: '127.0.0.1', fetch: () => new Response() });
const files = [];

// What the first server needs besides its socket stays open.
await serve().close();

try {
    for (;;) {
        files.push(await neko.open(neko.exePath, 'r'));
    }
} catch (e) {
    if (e.code !== 'EMFILE') {
        throw e;
    }
}

try {
    await serve().close();
    console.log('started');
} catch (e) {
    console.log(e.code);
}
