// Fixture for test-fetch-cookie-jar-rewrite.js.
//
// Runs in a child process with an isolated NEKO_HOME. Each answer of a server
// sets the cookie `a` again, so the jar is written each time, unless a Worker
// that takes and releases its lock, as other processes do, has it just then.
// At the last answer, nobody has it.
import path from 'neko:path';

const answers = Number(neko.args.at(-1));

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response('', { headers: { 'Set-Cookie': 'a=2; Path=/; Max-Age=86400' } }),
});

const request = async () => (await fetch(`http://127.0.0.1:${server.port}/`, { credentials: 'include' })).text();

const locker = new Worker(path.join(import.meta.dirname, 'cookie-jar-locker.js'));
const tellLocker = message => new Promise(resolve => {
    locker.onmessage = resolve;
    locker.postMessage(message);
});

await tellLocker(path.join(neko.env.NEKO_HOME, 'cookies.txt.LCK'));

for (let i = 0; i < answers; i++) {
    await request();
}

await tellLocker('stop');
locker.terminate();
await request();
await server.close();
