addEventListener('beforeunload', () => {
    crypto.subtle.digest('SHA-512', new Uint8Array(16 << 20)).then(() => {
        console.log('digest completed');
        tjs.exit(3);
    });
});
