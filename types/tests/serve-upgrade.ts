export {};

declare const server: neko.Server;
declare const request: Request;

server.upgrade(request);
server.upgrade(request, {});
server.upgrade(request, { data: 1 });
server.upgrade(request, { headers: { 'Sec-WebSocket-Protocol': 'chat' } });
server.upgrade(request, { data: 1, headers: new Headers({ a: 'b' }) });

// @ts-expect-error
server.upgrade(request, { header: { a: 'b' } });
// @ts-expect-error
server.upgrade(request, { headers: [['a', 'b']] });
// @ts-expect-error
server.upgrade(request, { headers: { a: 1 } });
