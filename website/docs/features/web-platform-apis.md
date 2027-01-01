---
sidebar_position: 1
title: Web Platform APIs
---

# Web Platform APIs

neko.js implements a number of Web Platform APIs to provide a familiar environment for JavaScript developers.

## Supported APIs

| API | Notes |
|-----|-------|
| [AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) / [AbortSignal](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) | Includes static `AbortSignal.abort()`, `timeout()`, `any()` |
| [atob / btoa](https://developer.mozilla.org/en-US/docs/Web/API/btoa) | Base64 encode/decode |
| [Blob](https://developer.mozilla.org/en-US/docs/Web/API/Blob) | |
| [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel) | Cross-worker pub/sub messaging. An open channel keeps a Worker running, but not the main program |
| [Channel Messaging API](https://developer.mozilla.org/en-US/docs/Web/API/Channel_Messaging_API) | `MessageChannel` / `MessagePort`, transferable across workers. As in Node.js, both ports get a `close` event when either of them is closed, and a port only keeps the program running while it has a `message` listener |
| [CompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream) / [DecompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream) | Formats: `gzip`, `deflate`, `deflate-raw` |
| [Console](https://developer.mozilla.org/en-US/docs/Web/API/Console) | |
| [Crypto](https://developer.mozilla.org/en-US/docs/Web/API/Crypto) | Includes [SubtleCrypto](#web-crypto-subtlecrypto) |
| [Direct Sockets](https://wicg.github.io/direct-sockets/) | TCP, TLS, UDP and Unix pipe sockets — see the [Networking](../guides/networking.md) guide |
| [DOMException](https://developer.mozilla.org/en-US/docs/Web/API/DOMException) | |
| [Encoding API](https://developer.mozilla.org/en-US/docs/Web/API/Encoding_API) | `TextEncoder` / `TextDecoder`, plus the streaming [`TextEncoderStream`](https://developer.mozilla.org/en-US/docs/Web/API/TextEncoderStream) / [`TextDecoderStream`](https://developer.mozilla.org/en-US/docs/Web/API/TextDecoderStream) |
| [EventSource](https://developer.mozilla.org/en-US/docs/Web/API/EventSource) | Server-Sent Events over `fetch`; no CORS (`withCredentials` is a no-op) |
| [EventTarget](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget) | |
| [fetch](https://fetch.spec.whatwg.org/) | See [HTTP connections](#http-connections), [Request headers](#request-headers) and [Integrity](#integrity) |
| [File](https://developer.mozilla.org/en-US/docs/Web/API/File) | |
| [FileReader](https://developer.mozilla.org/en-US/docs/Web/API/FileReader) | `readAsText()` reads UTF-8 only; another encoding ends in an `error` event |
| [FormData](https://developer.mozilla.org/en-US/docs/Web/API/FormData) | |
| [Import attributes](../guides/modules.md#import-attributes) | JSON, text, and bytes |
| [Navigator.userAgentData](https://wicg.github.io/ua-client-hints/#interface) | |
| [Performance](https://developer.mozilla.org/en-US/docs/Web/API/Performance) | |
| [queueMicrotask](https://developer.mozilla.org/en-US/docs/Web/API/queueMicrotask) | |
| [setTimeout, setInterval](https://developer.mozilla.org/en-US/docs/Web/API/setTimeout) | As in Node.js, a delay below 1 ms or above 2147483647 ms counts as 1 ms |
| [Storage API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API) | `localStorage` persists to SQLite at `$NEKO_HOME/localStorage.db`, or stays in memory when that file cannot be used; `sessionStorage` is in-memory |
| [Streams API](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API) | Streams can be sent to a Worker: see [Transferring streams](#transferring-streams) |
| [structuredClone](https://developer.mozilla.org/en-US/docs/Web/API/structuredClone) | Transferables: `ArrayBuffer`, `MessagePort`, `ReadableStream`, `WritableStream`, `TransformStream` |
| [URL](https://developer.mozilla.org/en-US/docs/Web/API/URL) | |
| [URLPattern](https://developer.mozilla.org/en-US/docs/Web/API/URLPattern) | |
| [URLSearchParams](https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams) | |
| [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) | Interpreter-based ([WAMR](https://github.com/bytecodealliance/wasm-micro-runtime)); some [limitations](#webassembly) |
| [WebSocket](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket) | [Extensions](#websocket--websocketstream-headers) |
| [WebSocketStream](https://developer.mozilla.org/en-US/docs/Web/API/WebSocketStream) | [Extensions](#websocket--websocketstream-headers) |
| [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Worker) | Structured-clone messaging with transferables (`ArrayBuffer`, `MessagePort`, `ReadableStream`, `WritableStream`, `TransformStream`). As in Node.js, a Worker ends once it has nothing left to do; a `message` listener keeps it running |
| [XMLHttpRequest](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest) | |

## HTTP connections

`fetch`, `XMLHttpRequest` and `EventSource` keep connections open for a few seconds and reuse them. Over HTTP/2 and HTTP/3 the requests to a server share one connection.

Over HTTP/1.1 a connection carries one response at a time, so each request made while the others are busy opens another connection. As in Node.js there is no limit on how many: to send many requests to one server, start only so many of them at once.

If a server does not accept a new connection within 10 seconds, the request fails, as in Node.js. That includes the TLS handshake. Behind a proxy, the handshake has 10 seconds from when the proxy has connected to the server.

A proxy may take longer to connect to the server: an HTTP proxy has 300 seconds, as in Node.js, and a SOCKS5 proxy has 15. To give up earlier, pass `signal: AbortSignal.timeout(ms)` to `fetch`.

While there is no connection to an HTTPS server yet, other requests to it wait for the first one to connect, as in Node.js 26: if the server speaks HTTP/2, they can share that connection. If it times out, the requests made at the same time fail with it, and those made later share a new connection.

Each connection takes a file descriptor. When it starts, neko raises the soft limit on them (`ulimit -Sn`) to the hard limit, as Node.js does. Programs started with `neko.spawn()` inherit the raised limit.

Each [Worker](https://developer.mozilla.org/en-US/docs/Web/API/Worker) has its own connections.

## Request headers

`fetch` takes the `Host` header from the URL and `Content-Length` from the body, as Node.js does:

- A `Host` header you set is ignored.
- A `Content-Length` header you set must be the length of the body. If it is not, `fetch` rejects with a `TypeError`.
- A `ReadableStream` body has no known length, so over HTTP/1.1 it is sent chunked. If you know the length, set `Content-Length`, and the body is sent with that instead.

neko.js has no HTTP cache. The `cache` option of `fetch` only adds the headers that ask caches on the way for a fresh response: `Cache-Control: max-age=0` for `no-cache`, and `Cache-Control: no-cache` with `Pragma: no-cache` for `no-store` and `reload`. A header of that name you set yourself is kept.

## Integrity

With the [`integrity`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit#integrity) option, `fetch` checks that the content is the one you expect. If the server returns anything else, `fetch` rejects with a `TypeError` that contains the actual hash.

```js
const response = await fetch('https://cdn.example.com/plugin.wasm', {
    integrity: 'sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC',
});
```

The value has the same format as the `integrity` attribute in HTML, and is checked as in Node.js:

- The algorithms are `sha256`, `sha384` and `sha512`. The hash is that of the decompressed content, in Base64.
- You can give several values, separated by spaces. Only those with the strongest algorithm count, and one of them has to match.
- Values with another algorithm are ignored. If there is no other value, for example because of a typo, the content is not checked.
- `fetch` only resolves once all of the content has arrived and has been checked, so all of it is kept in memory.
- A response without a body, such as the answer to a `HEAD` request, makes `fetch` reject.

## URLs with a user name and password

For a URL like `https://user:password@example.com/`, as in Node.js:

- `fetch` and `new Request()` throw a `TypeError`. A redirect to such a URL fails too.
- `EventSource` connects to `example.com` without sending the user name and password.
- `WebSocket` and `WebSocketStream` also connect without them. If the server answers with a 401 that asks for Basic authentication, they connect once more and send them as `Authorization: Basic`. Unlike Node.js, they do not do this for a 401 that asks for something else, and percent-encoded characters are decoded first.

`XMLHttpRequest` answers a 401 in the same way. This also works for a user name and password given to `open()`.

An `Authorization` header that you set yourself is sent from the start, and the user name and password are not used.

## Transferring streams

You can send a `ReadableStream`, `WritableStream` or `TransformStream` to a Worker or through a `MessagePort`. List it in `transfer` as well:

```js
// main.js
const worker = new Worker('./worker.js');
const file = await neko.open('data.txt', 'r');

worker.postMessage(file.readable, [ file.readable ]);
```

```js
// worker.js
self.onmessage = async ({ data: stream }) => {
    for await (const chunk of stream) {
        console.log(chunk.length);
    }
};
```

The Worker gets a new stream that is connected to yours, and yours is locked. The file is still read in the main thread, which sends each chunk to the Worker when the Worker asks for it. So the thread that a stream comes from has to keep running.

If you no longer want to read a stream that you got, call `cancel()`. Before you end a Worker, cancel or close the streams that it shares with other threads. Neither side is told when the other one is gone:

- `read()` never returns. The program can still end.
- The original stream stays locked, and its `cancel()` or `abort()` is not called. A file or connection behind it can stay open.

These limits are the same in Node.js:

- Each chunk is copied, so it can't contain a function or a `MessagePort`. If a chunk can't be copied, both streams fail with a `DataCloneError`.
- The copy of a byte stream is an ordinary `ReadableStream`. `getReader({ mode: 'byob' })` throws a `TypeError`.
- The copy has neither the methods of a subclass nor the properties that your program has added. For example, the copy of the `stdout` of a process that you started with `neko.spawn()` has no `text()`. Use `new Response(stream).text()` instead.
- A stream that you have sent doesn't keep its thread running. A Worker that sends one needs something else that does, such as a `message` listener.
- While a program waits for a `read()`, it keeps running, even if the original stream never has another chunk.

## Web Crypto (SubtleCrypto)

The global `crypto` object implements both [`getRandomValues()`](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues) / [`randomUUID()`](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) and the full [`crypto.subtle`](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto) ([`SubtleCrypto`](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto)) API.

All twelve `SubtleCrypto` methods are available: `digest`, `encrypt`, `decrypt`, `sign`, `verify`, `generateKey`, `deriveBits`, `deriveKey`, `importKey`, `exportKey`, `wrapKey`, and `unwrapKey`. The interfaces `Crypto`, `SubtleCrypto` and [`CryptoKey`](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey) are globals, so `key instanceof CryptoKey` works. Keys can be copied with `structuredClone()` and sent to a `Worker` with `postMessage()`, even if they are not extractable.

| Category | Algorithms |
|----------|-----------|
| Digest | SHA-1, SHA-256, SHA-384, SHA-512 |
| Symmetric encryption | AES-CBC, AES-CTR, AES-GCM |
| Key wrapping | AES-KW, plus `wrapKey`/`unwrapKey` with the encryption algorithms |
| Asymmetric encryption | RSA-OAEP |
| Signatures | RSASSA-PKCS1-v1_5, RSA-PSS, ECDSA, Ed25519, HMAC |
| Key agreement | ECDH, X25519 |
| Key derivation | PBKDF2, HKDF |

```js
// Hash some bytes.
const data = new TextEncoder().encode('hello world');
const digest = await crypto.subtle.digest('SHA-256', data);
console.log(new Uint8Array(digest));

// Generate an AES-GCM key and encrypt.
const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
```

For synchronous, streaming, or MD5/SHA-3 hashing, see the [`neko:hashing`](../guides/hashing.md) standard-library module.

## Extensions

### WebSocket / WebSocketStream headers

Both `WebSocket` and `WebSocketStream` support setting custom HTTP headers on the client handshake request. This is a non-standard extension useful for authentication, API keys, and other scenarios where you need to send headers during the WebSocket upgrade.

Certain headers related to the WebSocket handshake itself (e.g. `Connection`, `Upgrade`, `Sec-WebSocket-*`) are forbidden and will throw a `TypeError`.

#### WebSocket

Instead of passing protocols as the second argument, pass an options object with `headers` (and optionally `protocols`):

```js
const ws = new WebSocket('wss://example.com/ws', {
    protocols: ['chat'],
    headers: {
        'Authorization': 'Bearer my-token',
        'X-Custom-Header': 'value',
    },
});
```

The `headers` option accepts a plain object, a `Headers` instance, or an array or other iterable of `[name, value]` pairs.

In TypeScript, `new WebSocket()` rejects these options, because TypeScript's own declaration of `WebSocket` can't be extended. Give the constructor the type `neko.WebSocketConstructor` first:

```ts
const NekoWebSocket = WebSocket as neko.WebSocketConstructor;

const ws = new NekoWebSocket('wss://example.com/ws', {
    protocols: ['chat'],
    headers: { 'Authorization': 'Bearer my-token' },
});
```

#### WebSocketStream

Pass `headers` in the options object:

```js
const wss = new WebSocketStream('wss://example.com/ws', {
    protocols: ['chat'],
    headers: {
        'Authorization': 'Bearer my-token',
    },
});

const { readable, writable } = await wss.opened;
```

## WebAssembly

WebAssembly is powered by the [WAMR](https://github.com/bytecodealliance/wasm-micro-runtime) interpreter. Most of the JavaScript API is implemented:

- `WebAssembly.validate()`, `compile()`, `instantiate()`, and the `compileStreaming()` / `instantiateStreaming()` variants.
- `Module` (including `Module.exports()` and `Module.imports()`), `Instance`, `Memory`, `Table`, `Global`, and the `CompileError` / `LinkError` / `RuntimeError` types.
- Structured cloning of a `Module`: pass it to `structuredClone()`, or to a Worker with `postMessage()`. The copy uses the same bytes, but is compiled again.
- Function, global, memory, and table imports. A global import can be of any type, including `externref` and `funcref`. A mutable `Global` is shared with every instance that imports it.
- The reference-types, SIMD, and bulk-memory proposals. `externref` and `funcref` work in globals and tables, and as parameters and results of exported and imported functions.

The following is **not** currently supported:

- **A `memory.buffer` of 2 GiB or more** — the memory itself can grow to 4 GiB and the module can use all of it, but reading `buffer` throws a `RangeError` from 2 GiB on.

A function in a `Table` or a `Global` keeps the instance that it belongs to in memory. Once you replace the function, the instance can be garbage collected, unless something else still uses it.

If you replace the function while a WebAssembly function is running, for example in a JS function that the module imports, the instance stays until the outermost WebAssembly call has returned. The same goes for a function that an imported JS function returns as a `funcref`: its instance stays at least until then, even if the module doesn't keep the function.

A memory reserves address space for its `maximum`, or for 4 GiB if it has none, so that it doesn't move when it grows. Tools such as `top` count this as virtual memory. It takes up no RAM. If the address space is limited, for example with `ulimit -v`, the memory may not be able to grow to its `maximum`.

To run WASI modules, see [`neko:wasi`](../api/neko-wasi.md).

## WinterTC compliance

neko.js aims to be [WinterTC](https://wintertc.org/) compliant. Progress is tracked upstream, in [this txiki.js issue](https://github.com/saghul/txiki.js/issues/418).
