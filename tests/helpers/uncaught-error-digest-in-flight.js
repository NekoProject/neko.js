// The digest is still running when the error stops the program.
setTimeout(() => {
    crypto.subtle.digest('SHA-512', new Uint8Array(16 << 20)).then(() => {
        console.log('digest completed');
        tjs.exit(0);
    });
    tjs.readFile(import.meta.filename).then(() => {
        console.log('read completed');
        tjs.exit(0);
    });

    throw new Error('uncaught-with-digest');
}, 1);
