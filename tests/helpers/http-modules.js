// Import a module over HTTP in a process of its own, since an import blocks the one
// it is in, and see what is requested.
//
// respond(target, head) answers each request: a string is the source of the module,
// { location } a redirect to it.

import { createScriptedH1Server } from './scripted-h1-server.js';

export async function createModuleServer(respond) {
    const heads = [];
    const server = await createScriptedH1Server(async conn => {
        const head = await conn.head();

        if (head === undefined) {
            return;
        }

        heads.push(head);

        const answer = respond(head.slice('GET '.length, head.indexOf(' HTTP/1.1')), head);

        await conn.write(typeof answer === 'string'
            ? `HTTP/1.1 200 OK\r\nContent-Length: ${new TextEncoder().encode(answer).length}\r\nConnection: close\r\n\r\n${answer}`
            : `HTTP/1.1 302 Found\r\nLocation: ${answer.location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
        conn.close();
    });

    return {
        url: server.url,
        close: server.close,

        // How many there were since the last import().
        requests: () => heads.length,

        // Resolves with the request lines, the heads, and the default export or the error.
        async import(specifier) {
            heads.length = 0;

            const code = `import(${JSON.stringify(specifier)}).then(m => m.default, String).then(v => console.log(v))`;
            const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe', stderr: 'inherit' });
            const [ stdout ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

            return { lines: heads.map(head => head.split('\r\n')[0]), heads: [ ...heads ], result: stdout.trim() };
        },
    };
}
