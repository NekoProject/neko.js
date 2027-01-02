---
sidebar_position: 13
title: Migrating from txiki.js
---

# Migrating from txiki.js

neko.js is a fork of [txiki.js](https://github.com/saghul/txiki.js). Most programs written for txiki.js run unmodified: the `tjs` global and the `tjs:*` modules still work. What changes for all of them is the name of the executable, the data directory and the User-Agent.

Some code that works in txiki.js throws an error or behaves differently in neko.js. In most cases Node.js does the same. If your program uses one of these, read its section:

- [`fetch`, `Request` and `Response`](#fetch-request-and-response)
- [`Blob` and `File`](#blob-and-file)
- [`FormData`](#formdata)
- [`URLSearchParams`](#urlsearchparams)
- [`DecompressionStream`](#decompressionstream)
- [`crypto.subtle`](#web-crypto)
- [`structuredClone()` and `postMessage()`](#structuredclone-and-postmessage)
- [`localStorage` and `sessionStorage`](#localstorage-and-sessionstorage)
- [`WebSocket`](#websocket)
- [`neko.serve()`](#http-server)
- [Host names](#host-names)
- [Sockets](#sockets)
- [TLS sockets](#tls-sockets)
- [`UDPSocket`](#udp-sockets)
- [Unhandled rejections](#unhandled-rejections)
- [Events](#events)
- [Timers](#timers)
- [`performance`](#performance)
- [Top-level `await`](#top-level-await)
- [Names declared twice](#names-declared-twice)
- [Functions in blocks](#functions-in-blocks)
- [`import.meta.url`](#importmetaurl)
- [Imports in `eval()` and `new Function()`](#imports-in-eval-and-new-function)
- [HTTP imports](#http-imports)
- [Text imports](#text-imports)
- [Preloads](#preloads)
- [Workers](#workers)
- [SQLite](#sqlite)
- [Files](#files)
- [`neko:path`](#paths)
- [Child processes](#child-processes)
- [`neko.stdout` and `neko.stderr`](#stdout-and-stderr)
- [`neko:readline`](#readline)
- [FFI](#ffi)
- [WebAssembly](#webassembly)
- [Assertions](#assertions)
- [The command line](#command-line)

## What was renamed

| | txiki.js | neko.js | Does the old name work? |
|---|---|---|---|
| Executable | `tjs` | `neko` | No |
| Global object | `tjs` | `neko` | Yes, both are the same object |
| Standard library | `tjs:sqlite`, `tjs:path`, … | `neko:sqlite`, `neko:path`, … | Yes, both load the same module instance |
| Version field | `tjs.engine.versions.tjs` | `neko.engine.versions.neko` | Yes, both have the same value |
| Data directory | `~/.tjs` | `~/.neko` | No |
| Environment variables | `TJS_HOME`, `TJS_CA_BUNDLE`, `TJS_TEST_TIMEOUT`, `TJS_TEST_CONCURRENCY` | `NEKO_HOME`, `NEKO_CA_BUNDLE`, `NEKO_TEST_TIMEOUT`, `NEKO_TEST_CONCURRENCY` | Yes, when the `NEKO_*` variable is not set |
| User-Agent and `navigator.userAgentData` | `txiki.js/<version>` | `neko.js/<version>` | No |
| npm types package | `@txikijs/types` | `@neko.js/types` | No |
| Release archives | `txiki-<platform>.zip` | `neko-<platform>.zip` | No |

The types package declares both names, so TypeScript code that uses `tjs` or imports `tjs:*` still type-checks.

On Linux, a program that uses `tjs:ffi` needs [the executable whose name ends in `-gnu`](../getting-started.md).

## Data directory

neko.js picks its data directory in this order:

1. `NEKO_HOME`
2. `TJS_HOME`
3. `~/.neko`

Data in `~/.tjs` (cookies, `localStorage`, REPL history, the esbuild cache) is not copied over.

If you already set `TJS_HOME` for txiki.js, neko.js uses that directory too. Set `NEKO_HOME` to a different one so the two runtimes don't share their data.

A program made with `neko compile` keeps its cookies in memory, so they are gone when it ends. In txiki.js it saves them in `~/.tjs`.

## CA bundle

The CA bundle comes from the first of these that is set: `--tls-ca`, `NEKO_CA_BUNDLE`, `TJS_CA_BUNDLE`, `SSL_CERT_FILE`. Otherwise neko.js uses the embedded Mozilla bundle.

On macOS and Windows, it then also trusts the CAs installed in the system, which txiki.js does not read. Set `NODE_USE_SYSTEM_CA=0` to turn that off. See [CA certificates](../cli.md#ca-certificates).

## fetch, Request and Response

This code throws a `TypeError`, or makes `fetch()` reject with one. In a `neko.serve()` handler, that turns the answer into a `500`.

| Code that works in txiki.js | Why it fails | Write instead |
|---|---|---|
| `Response.redirect('/new', 302)` | A relative URL has no base here | `Response.redirect(new URL('/new', request.url))`, or `new Response(null, { status: 302, headers: { Location: '/new' } })` to send it as it is |
| `new Response('', { status: 204 })` | A 204, 205 or 304 can't have a body, not even an empty one | `new Response(null, { status: 204 })` |
| `for await (const chunk of response.body)` | `body` is `null` for a 204, 205 or 304 and for the answer to a `HEAD` request | `for await (const chunk of response.body ?? [])` |
| `response.text()` or `response.clone()` after reading a part of `response.body` | The body counts as used once anything was read from it | Read the rest from `response.body`, or read the first part from a `response.clone()` |
| `new Response(stream)` after reading a part of `stream` | The same | Take two streams from `stream.tee()`, and read the first part from one of them |
| `fetch(url, { body: '' })` | A `GET` or `HEAD` can't have a body, and `''`, `0` and `false` count as one | Leave out `body`, or pass `null` |
| `new Request('/path')` | A relative URL has no base here | `new Request(new URL('/path', base))` |

These requests go differently:

- **Aborting**: `fetch()` rejects with the reason of the signal. For `AbortSignal.timeout()` that is a `TimeoutError`, and for `controller.abort(reason)` it is `reason`. In txiki.js it is always an `AbortError`. To find out whether the request was aborted, check `signal.aborted`.
- **Redirects to another origin** don't get the `Authorization`, `Cookie` and `Proxy-Authorization` headers you set. If the other server needs them, use `redirect: 'manual'` and make the second request yourself.
- **Redirects with a 301 or 302** repeat a `PUT`, `PATCH` or `DELETE` at the new URL. In txiki.js they become a `GET`; now only a `POST` does. To have a `GET` follow any method, answer with a 303.
- **Redirects of a `ReadableStream` body** fail, unless the status is 303: the stream can't be read twice. Pass the body as a string, a `Uint8Array` or a `Blob`.
- **`method: 'patch'`** is sent in lowercase, which most servers refuse. Write `'PATCH'`.
- **An empty `Content-Type`** stays empty, in a `Request` and in a `Response`. In txiki.js it is replaced with the type of the body, such as `text/plain;charset=UTF-8`. To get that type, leave the header out.
- **A response that is not chunked and has no `Content-Length`** ends with the connection, also if the server resets it, as in Node.js. You get what has arrived until then. In txiki.js, reading the body fails after a reset. To notice a response that was cut short, have the server send a `Content-Length`.
- **Compressed responses**: reading the body fails if it is not in the format its `Content-Encoding` header names. In txiki.js you get the bytes as they came.
- **The `integrity` option** [is checked](../features/web-platform-apis.md#integrity): `fetch()` rejects if the content has another hash, and also if the response has no body, as for a `HEAD` request. txiki.js ignores the option. If the hash is out of date, replace it with the one in the error message after checking the content.
- **`data:` URLs** end at the first `#`, because what follows is the fragment. In txiki.js it is part of the data. Write a `#` in the data as `%23`, or pass the data through `encodeURIComponent()`. The `Content-Type` of the response is the parsed and normalized type, as in Node.js: `data:text/plain; charset=utf-8,x` gives `text/plain;charset=utf-8`, `data:image/svg+xml;utf8,…` gives `image/svg+xml`, and an invalid type such as `data:text,x` gives `text/plain;charset=US-ASCII`. In txiki.js it is what the URL says. If you compare it with a string, use the normalized form.
- **`file:` URLs**: the path ends at the first `?` or `#`. In txiki.js they are part of the file name. If the name of a file has one, write it as `%3F` or `%23`.
- **Requests made at the same time** use a connection each over HTTP/1.1, so they can arrive in any order. If the order matters, wait for one before you make the next.

`XMLHttpRequest` follows the same rules for redirects and compressed responses. It also ignores the body of a `GET` or `HEAD`, and `open()` throws a `SyntaxError` for a relative URL.

After an error, a timeout or `abort()`, nothing of the response is left in an `XMLHttpRequest`: `status` is 0, and the text, the headers and `responseURL` are empty. In txiki.js you can still read what had arrived. To use a part of the response, copy `responseText` in a `progress` listener.

If the response has no body, `responseText` is `''`. In txiki.js it is `null`. `JSON.parse()` accepts `null` but throws for `''`, so check for an empty text before you parse it.

## Blob and File

As in Node.js, `type` is in lowercase, with its parameters: `response.blob()` gives a `Blob` of type `text/plain;charset=utf-8` for a `Content-Type` of `text/plain;charset=UTF-8`. txiki.js keeps the capitals. Compare it with a string in lowercase.

This includes the `boundary` of a form, so `new Response(await request.blob()).formData()` doesn't find the fields if the boundary has capitals. Call `request.formData()`, or pass the `Content-Type` of the request to the new `Response`.

As in Node.js, `response.blob()` and `request.blob()` parse and normalize the `Content-Type`: `text/plain; charset=utf-8` gives a `Blob` of type `text/plain;charset=utf-8`, and an invalid type such as `json` gives `''`. If there are several values, the last valid one counts. In txiki.js the type is the text of the header. To get that text, read `response.headers.get('content-type')`. If you send the `Blob` on and the type is invalid, set the `Content-Type` yourself.

As in Node.js, `structuredClone()` and `postMessage()` copy a `Blob` or `File` itself, without the properties your program added to it and without the fields of a subclass. In txiki.js the copy is a plain object that has only those. Send them next to the `Blob`: `postMessage({ blob, id: blob.id })`.

As in Node.js, `text()` and `arrayBuffer()` read the real bytes of a `Blob`, also if a subclass overrides `stream()` or `size`. In txiki.js they return what `stream()` gives. To get that, call `new Response(blob.stream()).text()`, or override `text()` and `arrayBuffer()` too.

In the same way, a `Blob` made from other ones contains their real bytes, also if a subclass overrides `stream()` or `slice()`. txiki.js calls these methods to read the inner `Blob`. To use what they return, read it first: `new Blob([ await new Response(part.stream()).bytes() ])`.

## FormData

As in Node.js, a loop over the form gets a copy of each pair, so `pair[1] = 'new'` doesn't change the form. In txiki.js it does. Call `form.set(name, 'new')`.

`form.set()` replaces all fields with that name by a single one. If a name can occur more than once, don't call it in the loop, because the other values are lost. Make a new form instead. For example, to trim the values of a form that has only text fields:

```js
const next = new FormData();

for (const [name, value] of form) {
    next.append(name, value.trim());
}
```

## URLSearchParams

- `new URLSearchParams(null)` has a parameter with the name `null`. In txiki.js it is empty. Leave the argument out, or pass `undefined`.
- In a list of pairs, each one needs a name and a value and nothing else. `new URLSearchParams([['a']])` throws a `TypeError`; in txiki.js it is `a=undefined`.
- A name or value that can't be converted to a string, such as a symbol, throws an error. txiki.js leaves that parameter out.
- `entries()`, `keys()` and `values()` return an iterator, as in Node.js. In txiki.js they return an array. To use an index or `length`, or where a function takes an array, make an array of it: `[...params.keys()]`. In `neko:sqlite`, `stmt.all(params.values())` binds `NULL` to every parameter and doesn't throw. Write `stmt.all(...params.values())`.
- A loop over the parameters sees the changes you make in it. If it deletes the current one, it skips the next. Loop over a copy instead: `for (const [name, value] of [...params])`.

## DecompressionStream

As in Node.js, reading the decompressed data fails with a `TypeError` if the compressed data ends too early. In txiki.js you get the part that was there, without an error. The checksum of `gzip` data is always checked; txiki.js skips it if the end of the data arrives in two chunks.

Reading also fails if the data is damaged and refers to earlier output that doesn't exist. In txiki.js you get old contents of the memory instead, which can be what another stream decompressed. If the data uses a code that it doesn't define, txiki.js can go on until there is no memory left. The same goes for the compressed body of a response.

To use what is left of a damaged file, read it chunk by chunk and keep those that arrive before the error.

Reading also fails, after all of the decompressed data, if anything follows the end of the compressed data, even a single byte. txiki.js drops it without an error. To ignore it, read chunk by chunk in the same way.

A file made with `cat a.gz b.gz` has two parts, so reading it fails after the first one. To decompress all of it, run `gzip`:

```js
const { stdout } = neko.spawn(['gzip', '-dc', 'both.gz'], { stdout: 'pipe' });
const text = await new Response(stdout).text();
```

## Web Crypto

As in Node.js, changing the object that `key.algorithm` returns does not change the key. In txiki.js, a key signs with SHA-512 after `key.algorithm.hash.name = 'SHA-512'`. Generate or import the key with the hash you need.

As in Node.js, properties that your program defines on a key don't change what the key can do. In txiki.js, a key that is not extractable can be exported after `Object.defineProperty(key, 'extractable', { value: true })`, and with `usages` it gets more usages. Generate or import the key with `extractable` set to `true` and the usages you need.

As in Node.js, a secret or private key needs at least one usage. Without one, `importKey()`, `generateKey()`, `deriveKey()` and `unwrapKey()` fail with a `SyntaxError`. In txiki.js you get a key that can only be exported. If that is all you need, for example to convert a private key from PKCS#8 to JWK, pass any usage that the algorithm has for this type of key, such as `['sign']` for a private ECDSA key.

When `generateKey()` makes a pair, one of the usages must be for the private key: `['verify']` alone fails, `['sign']` works. The usages of a public key can be empty.

As in Node.js, a usage that doesn't exist, such as `'foo'`, is a `TypeError`. In txiki.js it is a `SyntaxError`. A usage that exists, but not for this algorithm, is a `SyntaxError` in both, for example `'encrypt'` for HMAC.

As in Node.js, `key.usages` and the `key_ops` of an exported JWK have each usage only once, in this order: `encrypt`, `decrypt`, `sign`, `verify`, `deriveKey`, `deriveBits`, `wrapKey`, `unwrapKey`. txiki.js keeps your order and repeated usages, so `['verify', 'sign', 'verify']` stays as it is. To check if a key has a usage, write `key.usages.includes('sign')` instead of comparing the whole list.

As in Node.js, the `length` of an HMAC key is a number of bits, and it is checked:

- A `length` that is `0`, negative, too large or not a number is an error. In txiki.js, `generateKey()` returns an empty key for `'abc'`, and a key of the default length for `0`. To get the default length, leave `length` out.
- `importKey()` throws a `DataError` if the key has more or fewer bytes than `length` needs. txiki.js ignores `length`. To use all bytes, leave it out.
- If `length` is not a multiple of 8, the key has another byte for the remaining bits, and the rest of that byte is `0`. For `250`, `generateKey()` returns 32 bytes; in txiki.js it returns 31. `importKey()` sets the rest of the last byte to `0` too, so the key makes other signatures than in txiki.js. To get the old ones, leave `length` out.

## structuredClone and postMessage

As in Node.js:

- Enumerable getters of the object itself are read, and the copy has the values they return. Getters of its class are not. What a getter throws is thrown by `structuredClone()` and `postMessage()`. In txiki.js, copying an object with an enumerable getter always fails.
- `postMessage()` throws a `DataCloneError` for a value that can't be copied, as `structuredClone()` does. In txiki.js it throws a `TypeError`. Check `error.name === 'DataCloneError'`. For a value that is nested too deeply, `structuredClone()` throws a `RangeError`; in txiki.js it throws a `DataCloneError`.
- `structuredClone()` throws a `DataCloneError` if an object is in the `transfer` list twice, as `postMessage()` does. In txiki.js, an `ArrayBuffer` can be listed twice. To remove duplicates, pass `[...new Set(list)]`.
- Properties with a symbol as their key are not copied. Use a string.
- A symbol as a value, also inside an object, an array or a `Map`, throws a `DataCloneError`. In txiki.js it is copied. Send a string instead.
- The copy of a frozen array is not frozen. In txiki.js, the copy that `structuredClone()` makes can't be changed. Call `Object.freeze()` on the copy if you need that.
- A `CryptoKey` is copied as a key, without the properties your program added to it. In txiki.js the copy is a plain object that has only those. Send them next to the key: `postMessage({ key, kid: key.kid })`.
- A `WebAssembly.Module` is copied as a module, so a Worker can instantiate one that you have compiled already. The Worker compiles it again.
- A `DataCloneError` is thrown for built-in objects that can't be copied, such as a `Response`, `Headers`, a `WebSocket`, a `MessageEvent`, a socket or a database. In txiki.js some of them become an object without their data. Send what you need from them: `postMessage([...headers])`.
- A `DataCloneError` is also thrown for a `ReadableStream`, `WritableStream` or `TransformStream` that is not in the `transfer` list. In txiki.js, a stream that is closed or has failed becomes a plain object. List the stream to [send it](../features/web-platform-apis.md#transferring-streams): `postMessage(stream, [stream])`. In txiki.js, streams can't be transferred.

The result of `neko.engine.compile()` can't be copied with `structuredClone()`. Use `neko.engine.deserialize(neko.engine.serialize(code))`. `neko.engine.serialize()` throws a `TypeError` for the built-in objects above, and also for a `Blob`, a `File`, a `CryptoKey` and a `WebAssembly.Module`.

As in Node.js, the copy of a typed array on a resizable `ArrayBuffer` or a growable `SharedArrayBuffer` behaves like the original:

- If you created the array without a length, its length follows the size of the buffer, and so does the length of the copy. In txiki.js, the length of the copy never changes. To keep it that way, pass the length: `new Uint8Array(buffer, 0, buffer.byteLength)`.
- If the buffer has become too small for the array, `structuredClone()` and `postMessage()` throw an error. In txiki.js, the copy can be an empty array, or the other side gets a `messageerror` event. Create a new array for the current size of the buffer, and copy that one.

Arrays are copied as in Node.js too:

- Holes stay holes: `0 in structuredClone([, 1])` is `false`, and `forEach()` and `map()` skip them. In txiki.js they become elements with the value `undefined`. To get those, use `Array.from(copy)`.
- Properties that are not elements are copied, such as the `index` and `groups` of a match. txiki.js leaves them out. If the value of one can't be copied, such as a function, `structuredClone()` and `postMessage()` throw an error. To copy only the elements, pass `[...list]`.
- Every match of `matchAll()` has the whole text as its `input`, and each of them gets a copy. For a long text, send only what you need, such as `matches.map(match => match[0])`.

## localStorage and sessionStorage

As in Node.js, the stored items are properties: `in` and `Object.keys()` find them, and `delete localStorage.token` removes the item. In txiki.js, `delete` does nothing.

- A property without an item is `undefined`. In txiki.js it is `null`, so a check like `localStorage.token === null` is never true any more. Write `localStorage.getItem('token') === null`.
- A value assigned to a symbol, as in `localStorage[Symbol('id')] = 1`, is not stored, so the next process doesn't have it. Use a string as the key. What txiki.js stored that way is under the text of the symbol: `localStorage.getItem('Symbol(id)')`.
- `Object.freeze()`, `Object.seal()` and `Object.preventExtensions()` throw a `TypeError`. So does `Object.defineProperty()` with a getter or setter, without a `value`, or with `configurable: false`. txiki.js accepts these calls, but they don't protect or store anything.

## WebSocket

- A handshake that is answered with a redirect fails. Connect to the final URL.
- Subprotocols have to be tokens, such as `chat.v1`, and different from each other. Otherwise the constructor throws a `SyntaxError`.
- If you ask for subprotocols and the server doesn't choose one of them, the connection fails with an `error` event. In txiki.js it opens, and `protocol` is empty.
- If the server chooses an extension such as `permessage-deflate`, the connection fails with an `error` event, because neko.js never asks for one. In txiki.js it opens. A server may only choose an extension that the client asked for, so this has to be fixed on the server.
- `WebSocket` sends no `Origin` header, and neither does `fetch()`. If the server asks for one, set it: `new WebSocket(url, { headers: { Origin: 'https://example.com' } })`.
- When the connection is lost, there is an `error` event and the close code is `1006`; in txiki.js it is `1005`, without an `error` event. The `closed` promise of a `WebSocketStream` rejects then.
- If the server breaks the WebSocket protocol, the connection is closed at once with an `error` event and the code `1006`, as in Node.js. That includes a Close frame with a code that may not be sent, such as `1005` or `5000`. In txiki.js, the `close` event can come much later, if the server leaves the connection open.
- A text message that isn't valid UTF-8 also closes the connection like that. In txiki.js you get the message, with `\ufffd` in place of the invalid bytes. If the data isn't text, have the server send it as a binary message.
- In an `error` event, `readyState` is already `CLOSED`. In txiki.js it is still `CONNECTING`. To find out whether the connection was ever open, remember that the `open` event came.
- No messages arrive after you call `close()`. Wait for the last answer before you call it.
- If the peer closes first, the messages that you sent before still go out, and the `close` event comes after that. `readyState` is `CLOSING` in the meantime. txiki.js drops the messages.
- After you call `close()`, a `WebSocket` waits for the server's answer as long as the server takes or sends data, as in Node.js. Your program keeps running until then. If the server does neither for 15 seconds, there is an `error` event, and the close code is `1006`. A server that was slow to take your messages gets up to 2 minutes. On Windows, only what the server sends counts, not what it takes.
- The `close` event, and the `close` handler of a server, come once the peer has ended the connection too, as in Node.js. If the peer leaves the connection open after the closing handshake, they come 15 seconds later. In txiki.js they come right after the handshake.
- `WebSocket.close()` throws a `DOMException` for arguments that are not allowed, as in Node.js. Its `name` is `InvalidAccessError` for a code other than `1000` and `3000` to `4999`, and `SyntaxError` for a reason longer than 123 bytes in UTF-8. txiki.js throws a `RangeError` for the code and a JavaScript `SyntaxError` for the reason, so check `error.name` instead of using `instanceof`. Such a call also throws when the connection is already closing or closed. In txiki.js it does nothing then.
- On the server, `ws.close(code)` throws a `RangeError` for a code that may not be sent. Use `1000`, or a code of your own from `3000` to `4999`.

## HTTP server

`request.url` is what the client sent. txiki.js decodes it first and merges repeated slashes:

| The client asks for | txiki.js | neko.js |
|---|---|---|
| `/a%20b` | `/a b` | `/a%20b` |
| `/a//b` | `/a/b` | `/a//b` |
| `/search?q=1+2` | `/search?q=1 2` | `/search?q=1+2` |

The table leaves out the scheme and the host. Take the parts from `new URL(request.url)`. Its `searchParams` are decoded; for the path, call `decodeURIComponent()` on each segment.

As in Node.js, `neko.serve()` throws an error with the code `EADDRINUSE` if another server of your program already uses the same `port` and `listenIp`. In txiki.js the second server starts, but the first one gets all the requests until you close it. To replace a server, wait for `await server.close()` before you start the next one.

The `listenIp` of `neko.serve()` must be an IP address. For anything else it throws a `TypeError`. In txiki.js, the name of a network interface such as `eth0` also works on Linux and macOS, and so does a host name on Windows. With any other string, the server starts, but gets no requests. To listen on the address of an interface, find it in `neko.system.networkInterfaces`. A link-local address (`fe80::…`) also needs the interface after it: `%` and its `name`, or its `scopeId` on Windows. For a host name, use `(await neko.lookup('localhost')).ip`.

`server.upgrade()` accepts a WebSocket client whatever subprotocols it offers. In txiki.js, the client gets a `400` if you don't choose one of them. To refuse such a client, check the `Sec-WebSocket-Protocol` header of the request, and return a `Response` with an error status instead of calling `server.upgrade()`.

`server.close()` closes open WebSockets with the code `1001` and calls the `close` handler for each. In txiki.js, clients see a lost connection and the handler isn't called. If a client doesn't answer, `await server.close()` takes up to 5 seconds. An error thrown in the `close` handler ends the program, as it does at any other time.

## Host names

As in Node.js, a host name or address with a null byte (`\0`) is refused with a `TypeError`. This applies to `neko.connect()`, `neko.listen()`, `neko.lookup()`, `TCPSocket`, `TLSSocket`, `UDPSocket`, `TCPServerSocket`, `TLSServerSocket` and the `listenIp` of `neko.serve()`. txiki.js ignores the null byte and what follows it, so for `evil.example\0.trusted.example` it connects to `evil.example` and also accepts the certificate of that server.

## Sockets

After you call `close()` on a socket, `read()` returns `done: true` and a `for await` loop ends. In txiki.js both wait forever.

The `writable` fails, so these promises are rejected. In txiki.js they succeed or stay pending. If your program doesn't handle the error, it ends with exit code 1:

- `writer.close()`, if it still waits for an earlier `write()`, or if you call it after `socket.close()`
- a `pipeTo()` into the socket that has not finished
- with UDP, a `write()` that still waits for an earlier one, or that comes after `socket.close()`

Call `await writer.close()` before `socket.close()`:

```js
writer.write(data);
await writer.close();
socket.close();
```

For a `pipeTo()`, wait until it has finished or handle its error.

If you call `close()` before a `TCPSocket`, `TLSSocket` or `PipeSocket` is open, `opened` rejects with an `AbortError`. In txiki.js it can reject with another error or stay pending. If you close such a socket and don't wait for `opened`, handle the error, or the program ends with exit code 1: `socket.opened.catch(() => {})`.

As in Node.js, a link-local IPv6 address in `localAddress` or `remoteAddress` has the network interface after it, such as `fe80::1%eth0`, or `fe80::1%12` on Windows. txiki.js leaves it out. To get the address alone, use `remoteAddress.split('%')[0]`.

## TLS sockets

- `neko.listen('tls', …)` and `TLSServerSocket` check the certificates of clients if `verifyPeer` is `true`. txiki.js lets everyone in. A client without a valid certificate can't connect any more.
- `ca` can be a string, bytes or an array of these. txiki.js ignores everything but a string and trusts its default CAs, so a connection that worked by accident can fail now. Any other type is a `TypeError`, and so are a `cert` or `key` that are not strings.

## UDP sockets

`write()` on the `writable` of a `UDPSocket` rejects if the message can't be sent, for example with `EMSGSIZE` if it is too large. In txiki.js, the first write that fails resolves, and only the later ones reject. If you don't wait for the write, the error is an unhandled rejection and ends the program with exit code 1. To ignore it, write `writer.write(message).catch(() => {})`.

## Unhandled rejections

neko.js looks for unhandled rejections after every callback, not once per turn of the event loop. A `catch()` that is added in a later callback, even in a timer that is due at the same time, comes too late: the program ends with exit code 1. Add it where you create the promise.

## Events

As in Node.js, an error that an event listener throws ends the program with exit code 1, once the code that dispatched the event has run. txiki.js prints the error and goes on. To go on as well, handle the error:

```js
addEventListener('error', event => {
    event.preventDefault();
    console.error(event.error);
});
```

This listener also gets the errors of timers, microtasks and other callbacks. The program goes on after them, too, as it does with an `uncaughtException` listener in Node.js. In txiki.js, these errors always end the program.

`dispatchEvent()` returns before any `await` or `then()` of the listeners goes on, as in Node.js. In txiki.js, they go on after each listener. If you need their result right after the call, let the listener hand you a promise, and wait for that:

```js
const event = new CustomEvent('save', { detail: { pending: [] } });

target.dispatchEvent(event); // a listener calls event.detail.pending.push(save())
await Promise.all(event.detail.pending);
```

The same goes for `open()`, `send()` and `abort()` of an `XMLHttpRequest`, and for the other calls that end a request: `abort()` of an `AbortController`, `cancel()` of a response body and `close()` of an `EventSource`. It also goes for `close()` of a server from `neko.listen()`. For events that come from outside, such as messages and responses, nothing changes.

Two smaller differences:

- A listener added while an event is dispatched does not get that same event.
- The `signal` option of `addEventListener()` has to be an `AbortSignal`. For anything else, `null` included, it throws a `TypeError`; txiki.js ignores the option. Leave it out, or pass `undefined`.

## Timers

As in Node.js, `setTimeout()` and `setInterval()` wait for 1 ms if the delay is above 2147483647 ms (about 25 days); txiki.js waits for the whole delay. To wait longer, set another timer when the first one fires. The shortest delay is also 1 ms, for `setTimeout(callback, 0)` too.

`setInterval(callback, 0)`, or without a delay, repeats until you call `clearInterval()`. txiki.js calls the callback only once. Use `setTimeout()` for that, or the program doesn't end.

`AbortSignal.timeout()` does not keep the program running. A program that waits for nothing else ends before the time is up. Use `setTimeout()` to wait.

It also checks the delay, which has to be an integer from 0 to 4294967295 (about 50 days). Other numbers, such as `-1`, `0.5`, `NaN` and `Infinity`, throw a `RangeError`, and anything that is not a number throws a `TypeError`, also a string like `'5000'`. txiki.js accepts them all. Round a delay that you calculate, and if it can be negative, use `Math.max(0, delay)`. For no timeout at all, leave the signal out.

## performance

`performance.mark()` uses the options in its second argument; txiki.js ignores them:

- Anything but an object throws a `TypeError`. This includes the index that `forEach()` passes, so write `names.forEach(name => performance.mark(name))` instead of `names.forEach(performance.mark)`.
- With `startTime`, the mark has that time instead of the current one. It has to be a number that is not negative.
- `detail` is copied like a value for `structuredClone()`, so a `detail` with a function throws a `DataCloneError`.

As in the standard, the name of a mark or measure is always a string: `performance.mark(1).name` is `'1'`. In txiki.js it is the number `1`. Compare it with a string. A symbol can't be a name.

`performance.getEntriesByType()` and `performance.getEntriesByName()` return the entries in the order of their `startTime`. txiki.js returns them in the order they were created, so a measure can now come before one that was created earlier. The last entry is not always the newest: to use the one you just created, take the return value of `mark()` or `measure()`.

`performance.getEntriesByName()` uses its second argument, the type: `getEntriesByName('a', 'mark')` returns no measures. txiki.js ignores it.

## Numbers as strings

As in Node.js, a power of two becomes a string with as few digits as possible: `String(2 ** -24)` is `'5.960464477539063e-8'`. In txiki.js it is `'5.9604644775390625e-8'`, and 53 other powers of two have too many digits as well. `JSON.stringify()` and `toExponential()` without an argument change in the same way, and so does `toString()` with another radix, such as `(0.5).toString(3)`. Both strings give the same number, so this only matters if you compare strings, for example with saved output or as the keys of an object.

## Top-level await

As in Node.js, a program exits with 13 and a warning if it ends while a top-level `await` is still waiting, because the rest of it never ran. txiki.js exits with 0. If such an `await` is there on purpose, call `neko.exit()` instead.

The `load` event fires once the program has run to its end; txiki.js already fires it at the first top-level `await`, and also when the program fails.

## Names declared twice

As in Node.js, a module fails to load with a `SyntaxError` if it declares the same name twice in one of these ways. txiki.js runs it.

- The name is imported, and declared again at the top level or with `var` in a block: `import x from './x.js'; let x;`
- The name is declared at the top level with `let`, `const`, `class` or `function`, and again with `var` in a block: `function x() {} { var x; }`

In code that you pass to `eval()`, a function can't have the name of an earlier `let`, `const` or `class`: `let x; function x() {}`

A block can't declare a name with `var` and again with `let`, `const`, `class` or `function`. This applies to all code, also in functions. txiki.js runs it if the name also has a `var` before the block, or is a parameter: `var x; { var x; let x; }`

In any function, `let`, `const` and `class` can't have the name of a parameter that is destructured: `function f({ x }) { let x; }`

The block of a `catch` can't declare a name with `let`, `const`, `class` or `function` if its parameter is destructured and has that name: `catch ({ x }) { let x; }`

Rename one of the two. In a block, you can also write `let` instead of `var` if only the block uses the variable.

A function in a block doesn't replace a destructured parameter with the same name: in `function f({ x }) { { function x() {} } return x; }`, `f({ x: 3 })` returns `3`. In txiki.js, it returns the function.

Outside of blocks, a function with a label is declared like one without, as in Node.js: after `x = 1; l: function x() {}`, `x` is `1`. In txiki.js, `x` is the function if you run this code with `tjs eval`.

## Functions in blocks

In code that isn't in strict mode, a function in a block is also a variable outside of the block. This only concerns `neko eval`, `new Function()` and code that you pass to `eval()`, because modules are always in strict mode. As in Node.js:

- The variable gets the value that the name has in the block when the declaration runs. After `{ x.count = 1; function x() {} }`, `x.count` is `1`. In txiki.js, `x` is a second function outside of the block, and `x.count` is `undefined`.
- If a block declares two functions with the same name, `x` is the second one. In txiki.js, it is the first.
- A function that is a branch of an `if` statement is not visible in the condition. After `if (typeof x === 'undefined') function x() {}`, `x` is the function. In txiki.js, it is `undefined`.
- If the block is in a function, a declaration called `arguments` replaces the arguments object: after `{ function arguments() {} }`, `typeof arguments` is `'function'`. In txiki.js, it is `'object'`.
- The function stays in its block if a `let`, `const` or `class` with the same name follows in a block around it: `{ { function x() {} } let x; }` doesn't declare `x` outside. In txiki.js, it does.

This also applies to code that a direct `eval()` runs: `let x = 1; eval('{ function x() {} }')` leaves `x` as it is. In txiki.js, it throws a `SyntaxError`.

A variable that such an `eval()` declares keeps its value if it exists already: after `eval('var x = 1'); eval('var x')`, `x` is `1`. In txiki.js, it is `undefined`.

## Functions that contain a variable with their own name

In `(function x() { … })`, a variable, parameter or function called `x` inside of the function hides the function itself, as in Node.js. In txiki.js, `x` can still be the function if the code calls `eval()` directly:

```js
(function x() {
    var x = 4;
    eval('');
    return x; // 4; in txiki.js: the function
})();
```

The same goes for a variable that `eval('var x = 4')` declares.

Without such a variable, `x` always stays the function. Assigning to it does nothing, or throws a `TypeError` if the assignment is in strict mode. In txiki.js, an assignment replaces it if it is in a nested function that calls `eval()` directly, or in the code that this `eval()` runs. An assignment in strict mode does nothing there if the function `x` isn't in strict mode itself.

## Assignments before a declaration

Assigning to a `const` before its declaration has run throws a `ReferenceError`, like for `let`: `x = 3; const x = 8;`. In txiki.js, it is a `TypeError`. Once the declaration has run, it is a `TypeError` in both.

In a `with` statement, assigning to a `let` or `class` too early throws a `ReferenceError` as well: `with ({}) { x = 6; } let x = 1;`. In txiki.js, this only throws if `x` is declared at the top level of a script.

Also in a `with` statement, `x = f()` calls `f()` before it throws one of these errors, and `||=`, `&&=` and `??=` don't throw if they have nothing to assign, so `const x = 8; with ({}) { x ||= 3; }` runs. In txiki.js, this is a `TypeError`, and `f()` isn't called if the assignment throws.

## Calls in a `with` statement

An optional call such as `f?.()` runs in a `with` statement, as in Node.js. In txiki.js, it usually throws an `InternalError`.

If code in a direct `eval()` calls a method of the object of a `with` statement, `this` is this object, as in Node.js:

```js
with ({ name: 'neko', f() { return this.name; } }) {
    eval('f()'); // 'neko'
}
```

In txiki.js, `this` is `undefined` there, or the global object if `f` isn't in strict mode. Without `eval()`, both give `f` the object.

## Parameters with default values

The default values and the body of a function use the same parameters, as in Node.js. In txiki.js, each has its own copy:

```js
function f(x, set = () => { x = 7; }) {
    set();
    return x;
}

f(2); // 7; in txiki.js: 2
```

The same goes for an assignment in a default value: `((x, y = (x = 5)) => x)(1)` returns `5`. In txiki.js, it returns `1`.

If the body declares the parameter again, for example with `var x`, that is a different variable from the one that the default values use. It starts with the value of the parameter.

A computed property name in a parameter doesn't see the variables that the body declares either:

```js
var x = 'k';

(function ({ [x]: a }) {
    var x = 1;
    return a; // 5; in txiki.js: undefined
})({ k: 5 });
```

It also can't use a parameter that comes after it: `({ [x]: a }, x) => a` throws a `ReferenceError`. In txiki.js, `x` already has its value there. If any parameter of the function has a default value, txiki.js behaves like Node.js in both cases.

## Destructured rest parameters

A rest parameter that is destructured doesn't count in the `length` of a function, as in Node.js: `((a, ...[b]) => b).length` is `1`. In txiki.js, it is `2`.

## Default values in `catch`

The parameter of a `catch` can't have a default value, as in Node.js: `catch ({ code } = {})` is a `SyntaxError`. txiki.js uses the default value if the program throws `undefined`. Take the value apart in the block instead:

```js
try {
    run();
} catch (error) {
    const { code } = error ?? {};
}
```

Default values inside of the braces or brackets are allowed in both: `catch ({ code = 'UNKNOWN' })`

## Variables called `arguments`

A parameter or variable called `arguments` replaces the arguments object, as in Node.js. In txiki.js, `arguments` can still be the object if the code calls `eval()` directly:

```js
(function (arguments) {
    eval('');
    return arguments; // 4; in txiki.js: the arguments object
})(4);
```

The same goes for a variable that `eval('var arguments = 4')` declares.

In a function whose parameters have default values, `var arguments` in the body is a different variable from the `arguments` in the default values:

```js
(function (get = () => typeof arguments) {
    var arguments = 4;
    return get(); // 'object'; in txiki.js: 'number'
})();
```

Without such a variable, the default values and the body share one `arguments`, so an assignment in one changes the other. In txiki.js, they don't if the function calls `eval()` directly.

A class can't be called `arguments` or `eval`, as in Node.js: `class arguments {}` is a `SyntaxError`, also in code that isn't in strict mode. txiki.js runs it. Methods and fields of a class can still have these names.

## Variables with the name of a parameter

If the parameters have default values, destructuring or `...`, a variable that a direct `eval()` declares hides the parameter of the same name, as in Node.js:

```js
(function (x = 3) {
    eval('var x');
    return x; // undefined; in txiki.js: 3
})();
```

After `delete x`, `x` is the parameter again. In txiki.js, `delete x` does nothing here, because `eval()` uses the parameter instead of declaring a variable.

If several parameters have the same name, a direct `eval()` uses the last one, like the rest of the function. In txiki.js, it uses the first:

```js
(function (x, x) {
    return eval('x'); // 2; in txiki.js: 1
})(1, 2);
```

This only concerns code that isn't in strict mode.

## Variables in `eval()`

In strict mode, which modules always use, code in `eval()` has variables of its own. Another direct `eval()` in that code uses the same variables, as in Node.js:

```js
eval(`
    var x = 1;
    eval('x = 2');
    x; // 2; in txiki.js: 1
`);
```

In txiki.js, the inner `eval()` gets copies of the variables that are declared with `var` or `function`.

In a loop that isn't in a function, functions that a direct `eval()` returns can share one variable in txiki.js, for example if the `eval()` is in the last part of a `for`:

```js
const list = [];

for (let i = 0; i < 3; list.push(eval('() => i')), i++);

list.map(f => f()); // [ 1, 2, 3 ]; in txiki.js: [ 3, 3, 3 ]
```

## import.meta.url

As in Node.js, spaces, `#`, `?`, `%`, letters outside ASCII and some other characters of the path are escaped. For `/my app/main.js`, the URL is `file:///my%20app/main.js`; in txiki.js it is `file:///my app/main.js`. On Windows, it is `file:///C:/app/main.js` instead of `file://C:\app\main.js`.

Code that removes `file://` from the URL gets the escaped path, and doesn't find the file. Use `import.meta.path` or `import.meta.dirname`.

## Imports in eval() and new Function()

In code that a module passes to `eval()` or `new Function()`, `import()` works as in that module, as in Node.js. Relative imports start from the directory of the module, or from its URL if it came over HTTP, and the scopes of an import map apply. In txiki.js, relative imports start from the current directory: `eval('import("./x.js")')` in `app/main.js` loads `x.js` instead of `app/x.js` if you run `tjs run app/main.js`.

To import a file from the current directory, use an absolute path: `eval('import(neko.cwd + "/x.js")')`.

## HTTP imports

Importing an `https:` URL fails if the server redirects to an `http:` URL. A module that was loaded over HTTPS can't import from an `http:` URL either. txiki.js loads both, although anyone on the network can replace code that arrives over plain HTTP. Change the URL to the final `https:` one. If the server has no HTTPS, import its `http:` URL from a file of your own.

## Text imports

As in Node.js, an import with `type: 'text'` drops the byte order mark that some editors on Windows write at the start of a file. In txiki.js, the string starts with `\uFEFF`. To see whether a file has one, import it with `type: 'bytes'`.

## Preloads

As in Node.js, a file runs only once if a `--preload` module loads it before it is run as the program or in a Worker. In txiki.js, it runs twice, and `import.meta.main` is `true` the second time if it is the program. In neko.js, `import.meta.main` stays `false`, so a program that checks it before it starts does nothing. If a preload needs something from the program, move that to a separate module and import it in both.

## Workers

As in Node.js, a Worker ends once it has nothing left to do: its module has run, and there is no timer, request, server or `message` listener that could still call its code. In txiki.js, it runs until you call `terminate()` or `self.close()`, and keeps the program running until then. If the Worker is still waiting at a top-level `await` when it ends, there is a warning on stderr.

An open `BroadcastChannel` keeps a Worker running, as in Node.js, so close it when you are done. It doesn't keep the main program running.

As in Node.js, `neko.exit()` in a Worker ends only that Worker; in txiki.js it ends the whole program. To end the program, post a message to the main script and call `neko.exit()` there.

An uncaught error, also in an event listener, ends the Worker. If the Worker object has no `error` listener, it is an uncaught error of the script that started the Worker, too, and ends the program with exit code 1. In txiki.js the program goes on. This also applies if code in the Worker imports the Worker's own file and handles the error there. In txiki.js, such an error is lost.

The Worker goes on after an error in a timer, a microtask, an event listener or another callback if its own `error` listener calls `preventDefault()`, as it does with an `uncaughtException` listener in Node.js. In txiki.js, an error in a timer or a microtask ends the Worker anyway.

In the `error` event of the Worker itself, `message` doesn't contain the type of the error: for a `TypeError: boom` in txiki.js, it is `boom`. To check the type, use `event.error`.

Messages for a Worker wait while it has no `message` listener, as they do in Node.js. In txiki.js, those that arrive once the module has run, or is at its first top-level `await`, are lost.

After `self.close()`, only the callback that called it goes on to its end. In txiki.js, other callbacks that are due at the same time still run. Post your last message before you call it.

If the Worker is waiting in a call of `neko:posix-socket`, such as `recv()`, `terminate()` interrupts it. In txiki.js, `terminate()` blocks until the call returns.

If the Worker is in a C function that it has called through FFI, `terminate()` gives it about 20 ms to return. After that, the function goes on in the background, and the program only ends once it has returned. In txiki.js, `terminate()` blocks until then. See [Blocking calls](ffi.md#blocking-calls).

If the Worker is running a query of `neko:sqlite`, `terminate()` stops it, and SQLite rolls back the statement and any open transaction. In txiki.js, `terminate()` blocks until the query has finished, and its changes are kept. If SQLite is waiting for a lock or sorting many rows, it goes on in the background like a C function. See [`neko:sqlite`](/docs/api/neko-sqlite).

As in Node.js, a `MessagePort` with a `message` listener stops keeping the program running once the other port is closed, or the Worker that has it has ended. In txiki.js, it does so until you close that port, too.

As in Node.js, a `MessagePort` only keeps the program running while it has a `message` listener. In txiki.js, a started port does so until you close it, even without one. If you have called `start()` only to keep the program running, add a `message` listener.

After the last `message` listener of a `MessagePort` is removed, or has run with `once: true`, new messages wait for the next one, as they do in Node.js. In txiki.js, they are lost.

## SQLite

A query that reads an integer above 2<sup>53</sup> - 1, or below the negative of that, throws a `RangeError`: a `number` can't hold it exactly, and txiki.js returns a different value without saying so. Read such values as `bigint` with the [`readBigInts`](/docs/api/neko-sqlite) option.

A `bigint` parameter that doesn't fit in 64 bits throws a `TypeError`; txiki.js stores a different value.

`db.close()` finalizes the statements of the database. Using one after that throws an error, while in txiki.js it still works. Close the database when you are done with its statements.

`new Database(file, options)` creates a missing file unless the options say `create: false` or `readOnly: true`. In txiki.js, it throws if the file is missing and there are options without `create: true`.

## Files

`close()` on a file handle waits for the reads and writes in progress. A read that waits for input, for example from a FIFO, keeps it waiting too; in txiki.js, `close()` is done at once.

`writeFile()` and the `writable` of a file handle reject if only a part of the data fits, for example because the disk is full. In txiki.js they can succeed with an incomplete file.

As in Node.js, `neko.open()` rejects with a `TypeError` for the flag `x` without `w` or `a`. txiki.js opens the file if it exists. To create a new file, use `wx`; to open one that exists, leave out the `x`.

A path with a null byte (`\0`) is refused with a `TypeError`, by the file functions and `import` as in Node.js, and also by `neko.watch()`, `neko.chdir()`, `new Database()`, `loadExtension()`, `dlopen()` and the `preopens` of a `WASI` object. `new Worker()` reports it with an `error` event, like a file that is missing. txiki.js ignores the null byte and what follows it, so writing to `uploads/x.html\0.png` creates `uploads/x.html`.

## Paths

On Windows, `join()` and `normalize()` of [`neko:path`](/docs/api/neko-path) keep a relative path relative, as in Node.js: `normalize('./C:/Users')` returns `.\C:\Users`. txiki.js returns the absolute path `C:\Users`, so a file name from a request can lead out of the directory you serve. Don't remove the `.\` at the start of the result.

The names of Windows devices, such as `CON`, `NUL` and `COM1`, get the same care when a colon follows them, also as in Node.js. `normalize('COM1:../../x')` returns `.\COM1:..\..\x`. If an argument of `join()` starts with such a name, `join()` only converts the slashes and keeps every `..`. In txiki.js, both return `x` for this path.

Paths that start with `\\.\` or `\\?\` keep only that as their root: `resolve('\\\\.\\PHYSICALDRIVE0')` returns the path unchanged. txiki.js takes the next part for the share of a server and adds a `\` at the end.

Only letters name a drive. In txiki.js, `isAbsolute('_:/x')` is `true` too.

## Child processes

`write()` on the `stdin` of a child process rejects if the child has already exited. In txiki.js, the first write that fails resolves, and only the later ones reject. If you don't wait for the write, the error is an unhandled rejection and ends the program with exit code 1. To ignore it, write `writer.write(data).catch(() => {})`.

On Windows, `neko.spawn()` throws an `EINVAL` error for `.bat` and `.cmd` files such as `npm.cmd`, as Node.js does. txiki.js runs them, together with any command contained in the arguments. See [how to run a batch file](child-processes.md#running-a-batch-file-on-windows).

The pipes of a child process stay open until it exits, as in Node.js, also those that your program no longer refers to. In txiki.js, garbage collection closes them. The child can then end with `SIGPIPE` when it writes, or sees the end of its `stdin`. If you relied on that end, close the stream yourself with `proc.stdin.close()`, or a child such as `cat` keeps running, and your program with it.

As in Node.js, neko.js keeps up to 64 KiB of output that your program has not read yet, for each of `stdout` and `stderr`. txiki.js keeps only one chunk, which can be a single line, so a child that prints many short lines has to wait much earlier. While less than 64 KiB is waiting, a process that the child has left running in the background keeps your program running too, as long as it holds the pipe open. In txiki.js, that ends with the first output.

A process that the child has left running in the background can go on writing to `stdout` and `stderr` after the child has exited. If your program no longer refers to a stream, neko.js reads the rest of its output and discards it, as Node.js does. In txiki.js, garbage collection closes the pipe, and that process can end with `SIGPIPE`. Output that is only discarded doesn't keep your program running. As long as your program refers to a stream, nothing is discarded, and a process that finds the pipe full waits until you read it.

As in Node.js, `neko.spawn()` throws a `TypeError` if the program, an argument, `cwd` or a name or value in `env` contains a null byte (`\0`). So does `neko.exec()`. In txiki.js, the child process gets only what is before it.

## Stdout and stderr

`write()` on `neko.stdout` and `neko.stderr` rejects if the data can't be written, for example with `EPIPE` if the program that reads the pipe has exited, or with `ENOSPC` if the disk is full. In txiki.js, the first write that fails resolves, and only the later ones reject. If you don't wait for the write, the error is an unhandled rejection and ends the program with exit code 1, much as in Node.js. This also applies to what a [`neko:readline`](/docs/api/neko-readline) interface writes. `console.log()` still ignores such errors.

If the output is a pipe, `write()` resolves once the pipe has taken all of the data, so it can wait for the program that reads it. In txiki.js it resolves at once, and what is still queued is lost if you then call `tjs.exit()`.

`console.log()` and `console.error()` write all of their text to a pipe, even after the program has used `neko.stdout` or `neko.stderr`. In txiki.js, what doesn't fit into the pipe is then lost. They wait for the program that reads the pipe, as they also do if `neko.stdout` was never used. While a `write()` to the same pipe is in progress, they return at once, and their text follows the data of that `write()`.

## Readline

As in Node.js, `Ctrl-C` closes a [`neko:readline`](/docs/api/neko-readline) interface on a terminal, and a waiting `question()` rejects with an `AbortError`. In txiki.js it only clears the line, so it can't be used to leave the program. Pass `onInterrupt` to decide yourself what it does.

`Ctrl-D` on an empty line ends the input: every later `readline()` and `question()` returns `null`. In txiki.js the next one waits for input again.

## FFI

These throw an error. txiki.js accepts them, and C gets other data than you wrote:

- **An array length in a C header** that is not a plain number, such as `char name[NAME_MAX]` or `int cells[4 * 4]`. Write out the number.
- **The last declaration in a C header** without a semicolon. In txiki.js, the function is missing from `symbols`.
- **A value that does not fit its type** in `defineEnum()`, or a run of elements that is too long for its `lengthOf` field. For an enum with a flag like `0x80000000`, pass `'u32'` as the second argument.
- **A string in a struct that a `JSCallback` returns**: its memory is freed before C can read it. Return a [pointer to memory that you keep](ffi.md#callbacks).

`null` and `undefined` are NULL for a `'string'` argument; txiki.js passes the text `"null"` or `"undefined"`.

A `JSCallback` only runs [on the thread that created it](ffi.md#callbacks). In txiki.js, C can call the one of a Worker from the main thread, which can crash the program.

## WebAssembly

As in Node.js, what you pass for a global import has to match its declaration in the module. Otherwise the instantiation throws a `LinkError`; txiki.js converts the value.

- A `WebAssembly.Global` needs the same type and the same `mutable`.
- A mutable global needs a `WebAssembly.Global`. A number is not enough.
- An `i64` needs a `BigInt`, and `i32`, `f32` and `f64` need a number.
- An `externref` takes any value. If you leave it out, the module gets `undefined`.
- A `funcref` needs `null` or a function that a WebAssembly instance exports.

A mutable `WebAssembly.Global` is shared: when a module changes it, JS and every other instance that imports it see the new value. In txiki.js each instance has a copy. To keep that, create a `Global` for each instance.

A `WebAssembly.Global` of type `externref` that you create without a value starts with `undefined`. In txiki.js it starts with `null`.

The same goes for a `WebAssembly.Memory`: its contents, size and `maximum` stay as they are when a module imports it. In txiki.js every instance gets a new, empty memory. The instantiation throws a `LinkError` if the memory has fewer pages than the module declares, or if the module declares a maximum and that of the memory is larger or missing.

A `WebAssembly.Table` is shared as well. JS and all instances that import it use the same elements, and an instance can call the functions that the others put there. In txiki.js every instance gets a table of its own, and a `Table` that JS creates is always empty. A table can now grow to its `maximum`, or to 10,000,000 elements.

A function that a module imports from another instance stays the same function object when the module exports it again or puts it into a table. In txiki.js, JS gets a new function from each instance.

An `i64` is always a `BigInt` in JS, whether it is the result of an exported function, the value of an exported global or an argument of an imported function. In txiki.js it is a number if it fits in 32 bits. With `f` returning such an `i64`, `f() + 1` now throws a `TypeError` and `f() === 5` is `false`. Write `f() + 1n` and `f() === 5n`, or convert the result with `Number()`.

If you leave out an `f32` or `f64` argument of an exported function, the function gets `NaN`, as if you had passed `undefined`. In txiki.js it gets 0.

Exported functions can take and return a `funcref`: `null`, or a function of any WebAssembly instance. In txiki.js you cannot pass one, and get a number as the result.

JS functions that a module imports can take and return `externref` and `funcref` values, in any position. In txiki.js, calling such a function throws an error if one of its parameters or its first result has one of these types.

Instantiating a module runs its start function and nothing else. If the module imports that function, txiki.js does not call it. txiki.js also runs the export `__post_instantiate`, and `_initialize` if the module imports WASI functions, or `__wasm_call_ctors` if it does not. These run the constructors of a C++ program, so call them yourself if your program relied on that. For a WASI module without `_start`, call [`wasi.initialize(instance)`](/docs/api/neko-wasi) before its other exports.

Some programs that work in txiki.js throw an error, as they do in Node.js:

- The instantiation throws a `TypeError` if the module imports WASI functions and you do not pass them under the name that it imports, `wasi_snapshot_preview1` or `wasi_unstable`. In txiki.js the module gets them anyway, and can read the stdin of your program and write to its stdout.
- The instantiation throws a `LinkError` if the module imports a WASI function that is not on the object you pass, because `neko:wasi` does not have it or because you left it out of a copy of `wasi.wasiImport`. In txiki.js the module still gets a function that you left out, and one that does not exist is only an error when the module calls it.
- The instantiation throws a `LinkError` if you pass a function of another instance and the module declares it with other parameter or result types. txiki.js calls the function anyway, for example with 0 for a missing argument.
- The instantiation throws a `LinkError` if the module imports a table and you do not pass a `Table`, or one that does not match the declaration. It needs the same element type and at least as many elements. If the module declares a maximum, that of the table must not be larger or missing.
- `table.grow()` throws a `RangeError` if the table cannot grow. txiki.js returns -1.
- `table.get()` and `table.set()` throw a `TypeError` for an index that is not a number from 0 to 4294967295. txiki.js reads 4294967296 as 0.
- `new WebAssembly.Table()` throws a `RangeError` if `initial` is more than 10,000,000.
- `new WebAssembly.Module()`, `WebAssembly.compile()` and `WebAssembly.instantiate()` throw a `TypeError` for a `SharedArrayBuffer`. Pass a typed array on it instead, for example `new Uint8Array(buffer)`.
- `new WebAssembly.Instance()`, `WebAssembly.instantiate()` and `WebAssembly.instantiateStreaming()` throw a `TypeError` if the import object is not an object, for example a number or a string. txiki.js ignores such a value if the module imports nothing. You can still leave the import object out, or pass `undefined`.
- `WebAssembly.validate()` throws a `TypeError` for anything but an `ArrayBuffer` or a typed array. txiki.js returns `false`.
- Compiling a buffer that is empty or detached throws a `CompileError`, and not a `TypeError`.
- An exported function throws a `TypeError` if you pass a number for an `i64` or leave out the argument. Pass a `BigInt` instead, for example `5n` or `BigInt(Date.now())`. txiki.js takes the number, but keeps only its lower 32 bits: `2 ** 32 + 3` becomes 3. An argument that you leave out is 0 there.
- `new WebAssembly.Global()` and setting `value` throw a `TypeError` if the type is `i64` and the value is a number. Use a `BigInt` here, too.
- `new WebAssembly.Global()` throws a `TypeError` if the type is `funcref` and you pass `undefined` as the value. Leave the value out or pass `null` instead.
- A string that is not an integer, for example `'abc'`, throws a `SyntaxError` if the type is `i64`. In txiki.js an exported function gets 0 for `'abc'`.
- An exported function throws a `TypeError` if you leave out an argument of type `funcref`.
- An exported function throws a `TypeError` if it takes or returns a `v128`, which has no counterpart in JavaScript. txiki.js runs the function if you leave out such an argument, and returns `undefined` for a result of that type.
- Reading the `value` of a `v128` global that a module exports throws a `TypeError`, and so does `valueOf()`. In txiki.js you get `undefined`.
- A call throws the error if the result of an imported function cannot be converted to the declared type, for example a `BigInt` for an `i32`, or `undefined` for an `i64`. txiki.js continues with 0 or `NaN`.
- A call throws a `TypeError` if an imported function returns a number for an `i64`. Return a `BigInt` instead, for example `5n` or `BigInt(Date.now())`. txiki.js takes the number, but keeps only its lower 32 bits: `2 ** 32 + 3` becomes 3.
- A call throws a `TypeError` if an imported function returns anything but `null` or a WebAssembly function for a `funcref`. That includes `undefined`, so a function without a `return` needs `return null`.
- A call throws a `TypeError`, and not a `RuntimeError`, if the module declares a parameter or a result of an imported JS function as `v128`, which has no counterpart in JavaScript. The JS function is not called in either.
- A call throws a `TypeError` if the module declares several results for an imported function and the function does not return an array, or another iterable, of exactly that many values. In txiki.js the module gets the return value as the first result, and arbitrary values for the others.
- The instantiation throws a `TypeError`, and not a `LinkError`, if you leave out the import object, or if it lacks a whole namespace that the module imports from. For `(import "env" "log" (func))` that is `env`. If only `log` is missing, you still get a `LinkError`.
- The instantiation throws a `RuntimeError`, and not a `LinkError`, if the start function of the module fails, or if a data or element segment does not fit into the memory or table.
- `wasi.start()` and `neko run` throw a `TypeError` if a WASI module exports both `_start` and `_initialize`. txiki.js runs both.
- `wasi.start()` throws a `RuntimeError`, and not an `Error`, if the module traps.

With `returnOnExit: false`, a WASI module that calls `proc_exit()` ends the process, or the Worker that it runs in, whichever of its functions you called. In txiki.js only `wasi.start()` does that, and any other exported function throws a `RuntimeError`.

Without that option, `wasi.start()` returns the exit code. This also works if the module calls a JavaScript function that calls the module again, and `proc_exit()` is called there. In txiki.js, `wasi.start()` throws a `RuntimeError` in that case, or returns 0 if your function catches the error.

`memory.buffer` cannot be transferred. `transfer()` throws a `TypeError`, and `structuredClone()` and `postMessage()` throw a `DataCloneError`. Byte streams transfer the views you give them, so you cannot read from one into the memory directly. Read into another buffer and copy the data:

```js
const reader = response.body.getReader({ mode: 'byob' });
const { value } = await reader.read(new Uint8Array(4096));

new Uint8Array(memory.buffer).set(value, offset);
```

## Assertions

`tjs:assert` is stricter than in txiki.js, so a test that passed there can fail. `equal()` and its other names, such as `deepEqual()`, compare by the rules of `deepStrictEqual()` in Node.js. They notice different contents in a `Map`, a `Set`, an `ArrayBuffer` or a `DataView`, different properties of errors and class instances, and `0` in place of `-0`.

`throws()` fails if its first argument is not a function, and if the exception doesn't have the properties of the object given as the second argument. txiki.js accepts both.

## Command line

- `neko compile` doesn't replace a file that neko didn't make, unless you name it: `neko compile server.js` fails if there is a file called `server`. Pass the name of the output, `neko compile server.js server`. The source file is never replaced.
- In `neko eval` and in code from stdin, relative imports start from the directory that `neko` was started in, as in Node.js. In txiki.js, they start from the directory that is current when the import runs, so they change after `tjs.chdir()`.
- `neko test` fails if `NEKO_TEST_CONCURRENCY` or `TJS_TEST_CONCURRENCY` is not a positive integer. In txiki.js, `0` runs no tests and succeeds.

## Bundling

`neko bundle` keeps imports of both `neko:*` and `tjs:*` out of the bundle. If you [run esbuild yourself](code-bundling.md#using-esbuild-directly), exclude both, because a dependency may still use the old names:

```bash
npx esbuild index.js --bundle --outfile=bundle.js \
    '--external:neko:*' '--external:tjs:*' \
    --target=esnext --platform=neutral --format=esm --main-fields=main,module
```

## Import maps

An [import map](modules.md#import-maps) matches the specifier as the script wrote it. A mapping for `neko:path` does not apply to `import 'tjs:path'`, and the other way around. Map both names if your code uses both.

Workers use the map of `--import-map` or `app.json` too. In txiki.js, only the main thread does.
