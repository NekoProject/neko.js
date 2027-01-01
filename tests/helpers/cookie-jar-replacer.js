// Worker for cookie-jar-contended.js: replaces the cookie jar it is sent the
// path of again and again, until it is terminated. By turns, the jar has the
// cookies that were in it, or as many for other paths. Says so once it has
// begun.

self.onmessage = async ({ data: jar }) => {
    const text = new TextDecoder().decode(await neko.readFile(jar));
    const jars = [ text.replaceAll('\t/p', '\t/q'), text ].map(t => new TextEncoder().encode(t));

    for (let i = 0; ; i++) {
        await neko.writeFile(`${jar}.new`, jars[i % 2]);

        try {
            await neko.rename(`${jar}.new`, jar);
        } catch {
            // Windows may refuse that while lws reads the jar.
        }

        if (!i) {
            self.postMessage('begun');
        }
    }
};
