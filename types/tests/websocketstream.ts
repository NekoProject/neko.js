export {};

// The example of the Web Platform APIs guide.
const wss = new WebSocketStream('wss://example.com/ws', {
    protocols: ['chat'],
    headers: {
        'Authorization': 'Bearer my-token',
    },
});

const { readable, writable } = await wss.opened;

const url = 'ws://127.0.0.1/';
const { signal } = new AbortController();

new WebSocketStream(url);
new WebSocketStream(new URL(url), {});
new WebSocketStream(url, { protocols: 'chat', headers: new Headers(), signal });
new WebSocketStream(url, { headers: new Map([['a', 'b']]) });

const address: string = wss.url;
const { extensions, protocol }: { extensions: string, protocol: string } = await wss.opened;

for await (const message of readable) {
    const size: number = typeof message === 'string' ? message.length : message.byteLength;
}

const writer = writable.getWriter();
await writer.write('text');
await writer.write(new Uint8Array(1));
await writer.write(new DataView(new ArrayBuffer(1)));
await writer.write(new ArrayBuffer(1));
await writer.write(new Uint8Array(new SharedArrayBuffer(1)));
await writer.write(new Blob(['a']));
await readable.pipeTo(writable);

wss.close();
wss.close({});
wss.close({ closeCode: 3000, reason: 'done' });
const { closeCode, reason }: { closeCode: number, reason: string } = await wss.closed;

await writer.abort(new WebSocketError());
await readable.cancel(new WebSocketError('failed', { closeCode: 4000, reason: 'done' }));
wss.closed.catch(error => {
    if (error instanceof WebSocketError) {
        const exception: DOMException = error;
        const info: [number | null, string] = [error.closeCode, error.reason];
    }
});

// @ts-expect-error
new WebSocketStream();
// @ts-expect-error
WebSocketStream(url);
// @ts-expect-error
new WebSocketStream(url, 'chat');
// @ts-expect-error
new WebSocketStream(url, ['chat']);
// @ts-expect-error
new WebSocketStream(url, { header: { a: 'b' } });
// @ts-expect-error
new WebSocketStream(url, { headers: { a: 1 } });
// @ts-expect-error
new WebSocketStream(url, { protocols: 1 });
// @ts-expect-error
new WebSocketStream(url, { signal: new AbortController() });
// @ts-expect-error
wss.url = url;
// @ts-expect-error
wss.close(1000);
// @ts-expect-error
wss.close({ code: 1000 });
// @ts-expect-error
await writer.write(1);
// @ts-expect-error
await writer.write(new SharedArrayBuffer(1));
// @ts-expect-error
for await (const message of readable) message.toUpperCase();
// @ts-expect-error
new WebSocketError('failed', 1000);
// @ts-expect-error
new WebSocketError().closeCode.toFixed();
