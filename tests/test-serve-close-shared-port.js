import assert from 'tjs:assert';

// Two servers can have the same port: the second one gets the listening socket when the first one is closed.
// So nothing holds the first one any more, and its close() has nothing to wait for. When that happened in the
// turn that started it, as the first use of the network in the program, lws did not tell that it was gone.
const serve = (port, name) => neko.serve({ port, listenIp: '127.0.0.1', fetch: () => new Response(name) });

const a = serve(0, 'a');
const b = serve(a.port, 'b');

await a.close();

const response = await fetch(`http://127.0.0.1:${b.port}/`);

assert.eq(await response.text(), 'b', 'the second server goes on');

await b.close();
