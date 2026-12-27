import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// All of these dispatch their events the same way, from very different places. Each
// program would exit with 0 if the exception was lost.
const listener = '() => { throw new Error("from the listener"); }';
const server = `const server = neko.serve({
    port: 0,
    fetch(request, { server }) {
        return server.upgrade(request) ? undefined : new Response('data: x\\n\\n', {
            headers: { 'content-type': 'text/event-stream' },
        });
    },
    websocket: { open(ws) { ws.sendText('x'); } },
});
const host = '127.0.0.1:' + server.port;`;
const end = 'setTimeout(() => neko.exit(0), 5000);';
const programs = {
    AbortSignal: `const c = new AbortController(); c.signal.onabort = ${listener}; setTimeout(() => c.abort());`,
    'AbortSignal.timeout': `AbortSignal.timeout(1).onabort = ${listener}; ${end}`,
    BroadcastChannel: `new BroadcastChannel('x').onmessage = ${listener}; new BroadcastChannel('x').postMessage(1); ${end}`,
    EventSource: `${server} new EventSource('http://' + host).onmessage = ${listener}; ${end}`,
    MessagePort: `const c = new MessageChannel(); c.port2.onmessage = ${listener}; c.port1.postMessage(1); ${end}`,
    WebSocket: `${server} new WebSocket('ws://' + host).onmessage = ${listener}; ${end}`,
    Worker: `new Worker(URL.createObjectURL(new Blob([ 'postMessage(1)' ]))).onmessage = ${listener}; ${end}`,
    XMLHttpRequest: `${server} const x = new XMLHttpRequest(); x.onload = ${listener};
        x.open('GET', 'http://' + host); x.send(); ${end}`,
    beforeunload: `addEventListener('beforeunload', ${listener});`,
    unhandledrejection: `addEventListener('unhandledrejection', event => {
        event.preventDefault();
        (${listener})();
    }); Promise.reject(new Error('rejected')); ${end}`,
};

await Promise.all(Object.entries(programs).map(async ([ name, program ]) => {
    const { status, stderr } = await runProgram([ neko.exePath, 'eval', program ]);

    assert.ok(stderr.startsWith('Error: from the listener\n'), `${name}: ${stderr}`);
    assert.eq(status.exit_status, 1, name);
}));
