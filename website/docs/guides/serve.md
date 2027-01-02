---
sidebar_position: 5
title: Serving HTTP
---

# Serving HTTP

neko.js includes a high-performance HTTP/HTTPS server with WebSocket support. The quickest way to stand one up is the `neko serve` command, which runs a module that default-exports a `fetch` handler.

## `neko serve`

```bash
neko serve app.js
```

The module must `export default` an object with a `fetch` method (and, optionally, `websocket` handlers):

```js
// app.js
export default {
    fetch(request) {
        const url = new URL(request.url);

        return new Response(`Hello World!\nYou requested: ${url.pathname}\n`);
    },
};
```

The handler receives a standard [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request) and returns a [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response) (or a promise resolving to one). On startup, the server prints the address it is listening on:

```
Listening on http://localhost:8000/
```

### Options

| Option | Description |
|--------|-------------|
| `-p`, `--port PORT` | Port to listen on (default `8000`) |
| `--tls-cert FILE` | Path to a TLS certificate PEM file (enables HTTPS) |
| `--tls-key FILE` | Path to the matching TLS private key PEM file |

`--tls-cert` and `--tls-key` must be supplied together.

### The request context

The `fetch` handler receives a second argument — a context object — with the server instance, the remote client address and the HTTP version of the request (`'1.0'`, `'1.1'`, `'2'` or `'3'`):

```js
export default {
    fetch(request, { server, remoteAddress, httpVersion }) {
        console.log(`HTTP/${httpVersion} request from ${remoteAddress}`);

        return new Response('ok');
    },
};
```

`server` is used to upgrade requests to WebSockets (see below).

`request.method` is the method as the client sent it. Over HTTP/2 and HTTP/3 that can be any method. Over HTTP/1.1 it is one of those Node.js takes as well, its `http.METHODS` (`PROPFIND`, `REPORT`, `QUERY` and so on, in uppercase): any other gets a `400` response. So does a header name with characters that are not allowed, and a `Host` that is not just a host with an optional port. `CONNECT` always gets a `405` response. The handler is not called for these.

`request.url` has the host of the `Host` header. A client can also send a whole URL in its place, as for a proxy, and that is `request.url` then. For `OPTIONS *`, which is about the whole server, the path is `/`.

As with Node.js, an HTTP/1.1 client has a minute to send the headers, and five minutes for the whole request. After that the connection closes, with a `408` response if the body is late. Over HTTP/2 and HTTP/3 there is no limit.

For the response there is no limit: a client can pause a download and go on with it later. Only an HTTP/1.1 client that has ended its side of the connection is cut off after it takes nothing for 30 seconds, because it may be gone.

### The response

If the handler throws, or returns something other than a `Response`, the client gets a `500` response, and the error is printed with `console.error()`.

The body of the `Response` can be a `ReadableStream`. If it fails after the headers went out, it's too late for another status. The server breaks off the response instead, so the client gets an error rather than a body that looks complete: over HTTP/1.1 the connection closes, over HTTP/2 and HTTP/3 the stream is reset. Only an HTTP/1.0 client can't tell that from the end of the body. The error is printed here too.

An HTTP/1.1 client can end its side of the connection right after the request, as `nc -N` does. As with Node.js, it still gets what the handler has returned by then, but nothing that comes later, because a client that is gone looks the same. So it gets no response from a handler that reads a file first, and a stream that isn't complete is cancelled.

A response to `HEAD`, a `204` and a `304` have no body. If the handler gives one, it's not sent, and a stream is cancelled.

The server decides how the response is sent, so the `Connection`, `Keep-Alive`, `Transfer-Encoding` and `Content-Length` of the handler are ignored, with two exceptions:

- `Connection: close` has an HTTP/1.1 connection closed after the response, for example when the program is about to restart.
- A response to `HEAD` and a `304` keep the `Content-Length`.

Over HTTP/2 and HTTP/3, headers like `Upgrade` are left out too, which are not allowed there.

## WebSockets

To accept WebSocket connections, call `server.upgrade(request)` from the `fetch` handler when an upgrade is requested, and provide a `websocket` object with event handlers, all of them optional:

```js
// ws-echo-server.js — run with: neko serve ws-echo-server.js
export default {
    fetch(request, { server }) {
        if (request.headers.get('upgrade') === 'websocket') {
            server.upgrade(request);

            return;
        }

        return new Response('This is a WebSocket server.\n');
    },
    websocket: {
        open(ws) {
            console.log('Client connected');
        },
        message(ws, data) {
            ws.sendText(`echo: ${data}`);
        },
        close(ws, code, reason) {
            console.log(`Client disconnected: ${code} ${reason}`);
        },
    },
};
```

`server.upgrade()` must be called synchronously inside `fetch`, and the handler should return without a `Response` once it does. An error after that is only printed: the client is connected.

If the handler doesn't call it, the client gets its `Response` like for any other request, for example a `401`. `server.upgrade()` returns `false` if there can't be a WebSocket: the client didn't ask for one, the server has no `websocket` option, or it's too late.

A client can offer subprotocols, as in `new WebSocket(url, ['chat.v2', 'chat.v1'])`. They are in the `Sec-WebSocket-Protocol` header of the request, separated by commas. To choose one of them, send it back in the `headers` option:

```js
const offered = request.headers.get('sec-websocket-protocol') ?? '';

if (offered.split(',').some(name => name.trim() === 'chat.v2')) {
    server.upgrade(request, { headers: { 'Sec-WebSocket-Protocol': 'chat.v2' } });
} else {
    server.upgrade(request);
}
```

If you don't choose one, the server still accepts the connection, and the client decides whether to use it without a subprotocol. The `WebSocket` of neko.js and of Node.js closes it with an error. A client also closes the connection if you send a name that it did not offer. If it offered none, the header is left out.

The connection object passed to the handlers exposes:

| Member | Description |
|--------|-------------|
| `ws.sendText(string)` | Send a text message |
| `ws.sendBinary(data)` | Send a binary message, given as an `ArrayBuffer` or a `Uint8Array` |
| `ws.close(code?, reason?)` | Close the connection, after the messages sent so far. The code is `1000` by default |
| `ws.data` | Arbitrary data associated at upgrade time via `server.upgrade(request, { data })` |

The `message` handler gets a string for a text message and an `ArrayBuffer` for a binary one, which `ws.sendBinary()` can send back as it is. Check `typeof data === 'string'` before using it as text, because the client decides which kind it sends.

The `close` handler gets the code and the reason that the client's Close frame has, also when it is the answer to `ws.close()`. The code is `1005` if the frame has none, and `1006` if the connection ended without a Close frame. It runs once the client has ended the connection as well. If the client leaves the connection open after the closing handshake, that is 15 seconds later.

If the client closes first, it still gets the messages that you sent before its Close frame came, and the `close` handler runs after that. What you send later is dropped.

Whoever closes first, a slow client gets the time that it needs for the messages, but one that takes nothing for 15 seconds is cut off. This can also happen to a client that reads less than about 40 KB per second, because the system only reports in large steps what the client took. After `ws.close()`, the client has 15 seconds to answer the Close frame once its system has everything. One that was slow until then may still have to read much of it, so it gets up to 2 minutes. That it goes on sending messages doesn't give it more time. On Windows, the 15 seconds start when the server's system has taken the last message, and a client that is still reading by then is cut off.

`server.close()` closes the WebSockets as well. Each client gets the messages sent so far, then a Close frame with the code `1001`, and the `close` handler is called as usual. A client that takes longer than 5 seconds for this is cut off, and the handler gets `1006` if the client has not answered by then. `await server.close()` waits for all of them.

WebSockets use HTTP/1.1. A server with `tls` offers it next to HTTP/2, and a client opens a connection of its own for a WebSocket, so there is nothing to configure, unless you set [`tls.alpn`](#http2) to a list without `http/1.1`: clients can't open a WebSocket then.

## HTTPS

Generate a self-signed certificate for local testing:

```bash
openssl req -x509 -newkey rsa:2048 -keyout key.pem -out cert.pem -days 365 -nodes -subj '/CN=localhost'
```

Then serve over HTTPS:

```bash
neko serve --tls-cert cert.pem --tls-key key.pem app.js
```

The startup log reflects the `https://` scheme.

## Programmatic API

`neko serve` is a thin wrapper around [`neko.serve()`](/docs/api/global.neko.Function.serve), which you can call directly for full control — custom bind address, TLS configuration as in-memory PEM strings, graceful shutdown, and more:

```js
const cert = new TextDecoder().decode(await neko.readFile('cert.pem'));
const key = new TextDecoder().decode(await neko.readFile('key.pem'));

const server = neko.serve({
    port: 8443,
    tls: { cert, key },
    fetch(request) {
        return new Response('Hello HTTPS!\n');
    },
});

console.log(`Listening on https://localhost:${server.port}/`);
```

A shorthand form accepts just the `fetch` handler:

```js
const server = neko.serve((request) => new Response('Hello!'));
```

The returned [`Server`](/docs/api/global.neko.Interface.Server) exposes `server.port` and `await server.close()`. It is also async-disposable, so `await using server = neko.serve(...)` closes it automatically at the end of the scope. See [`ServeOptions`](/docs/api/global.neko.Interface.ServeOptions) for the full set of options, including the [`TlsOptions`](/docs/api/global.neko.Interface.TlsOptions) `ca`, `passphrase`, and `requestCert` fields for mutual TLS.

### HTTP/2

HTTPS connections negotiate HTTP/2 automatically via ALPN: a client that advertises `h2` gets HTTP/2, otherwise the connection falls back to HTTP/1.1. The request handler is identical either way.

To restrict which protocols the server offers, set `tls.alpn` to a list in preference order. For example, `alpn: ['h2']` requires HTTP/2 — a client that cannot speak it has no protocol in common and fails the TLS handshake instead of downgrading:

```js
neko.serve({
    tls: { cert, key, alpn: ['h2'] },
    fetch(request) {
        return new Response('HTTP/2 only\n');
    },
});
```

### HTTP/3

Set `http3: true` to also serve HTTP/3 over QUIC (UDP) on the same port. The
server keeps serving HTTP/1.1 and HTTP/2 over TCP and advertises HTTP/3 to those
clients with an `Alt-Svc` response header, so a client that supports it upgrades
to HTTP/3 on a subsequent request. The request handler is identical across all
three versions. HTTP/3 requires TLS (QUIC is always encrypted), so the `tls`
option is mandatory.

```js
neko.serve({
    tls: { cert, key },
    http3: true,
    fetch(request) {
        return new Response('served over h1, h2 or h3\n');
    },
});
```

`fetch()` performs the client side of this automatically: it learns HTTP/3
availability from a server's `Alt-Svc` header and upgrades a later same-origin
request to HTTP/3 on its next fresh connection (a warm HTTP/1.1 or HTTP/2
connection keeps being reused until then). HTTP/3 requires TLS (QUIC is always
encrypted), so `cert` and `key` are mandatory.
