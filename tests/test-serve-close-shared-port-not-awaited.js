// A program that closes its servers without waiting for them has to end. This is the hardest case for that:
// two servers with the same port, closed in the turn that started them, as the first use of the network in the
// program. Closing the first one hands its listening socket to the second, so it is gone at once, and lws only
// tells that if it has set up the server before the event loop runs. This has to stay the only code here.
const first = neko.serve({ port: 0, listenIp: '127.0.0.1', fetch: () => new Response() });
const second = neko.serve({ port: first.port, listenIp: '127.0.0.1', fetch: () => new Response() });

first.close();
second.close();
