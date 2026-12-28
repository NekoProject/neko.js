export {};

const NekoWebSocket = WebSocket as neko.WebSocketConstructor;
const url = 'ws://127.0.0.1/';
const params = new URLSearchParams({ a: 'b' });

new NekoWebSocket(url);
new NekoWebSocket(new URL(url));
new NekoWebSocket(url, 'chat');
new NekoWebSocket(url, ['chat']);
new NekoWebSocket(url, {});
new NekoWebSocket(url, { protocols: 'chat' });
new NekoWebSocket(url, { protocols: ['chat'], headers: { a: 'b' } });
new NekoWebSocket(url, { headers: new Headers() });
new NekoWebSocket(url, { headers: [['a', 'b']] });
new NekoWebSocket(url, { headers: new Map([['a', 'b']]) });
new NekoWebSocket(url, { headers: params });
new NekoWebSocket(url, { headers: params.entries() });
declare const either: string[] | neko.WebSocketOptions;
new NekoWebSocket(url, either);

const ws: WebSocket = new NekoWebSocket(url);
ws.onopen = () => { if (ws.readyState === NekoWebSocket.OPEN) ws.send('x'); };
const dom: typeof WebSocket = NekoWebSocket;
new dom(url);
class Sub extends NekoWebSocket { constructor() { super(url, { headers: { a: 'b' } }); } }
new Sub().close();

// @ts-expect-error
new NekoWebSocket(url, { header: { a: 'b' } });
// @ts-expect-error
new NekoWebSocket(url, { headers: 'a' });
// @ts-expect-error
new NekoWebSocket(url, { headers: { a: 1 } });
// @ts-expect-error
new NekoWebSocket(url, { headers: params.keys() });
// @ts-expect-error
new NekoWebSocket(url, { headers: [['a']] });
// @ts-expect-error
new NekoWebSocket(url, { protocols: 1 });
// @ts-expect-error
new NekoWebSocket(url, 1);
// @ts-expect-error
new NekoWebSocket(url, new Headers());
// @ts-expect-error
new NekoWebSocket();
