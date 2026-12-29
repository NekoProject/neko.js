/* global tjs */

import core from 'tjs:internal/core';

import { HttpClient } from '../http-client.js';

import { initBody } from './body.js';
import { Headers, entriesToSend } from './headers.js';
import { checkIntegrity } from './integrity.js';
import { parseMimeType, serializeMimeType } from './mime-type.js';
import { Request } from './request.js';
import { Response, createResponse, nullBodyStatuses } from './response.js';

// HTTP/3 is handled entirely inside lws (native Alt-Svc discovery, QUIC-first
// racing on cold connects, fallback to TCP, and per-origin cooldown), so fetch
// itself is transport-agnostic — no h3 discovery, upgrade, or retry lives here.

// Make a file's stream fail with signal.reason when the signal aborts.
function abortableStream(stream, signal) {
    const reader = stream.getReader();
    let onAbort;

    const removeListener = () => signal.removeEventListener('abort', onAbort);

    reader.closed.then(removeListener, removeListener);

    return new ReadableStream({
        type: 'bytes',
        start(controller) {
            onAbort = () => {
                controller.error(signal.reason);
                reader.cancel(signal.reason).catch(() => {});
            };

            signal.addEventListener('abort', onAbort);
        },
        async pull(controller) {
            const { value, done } = await reader.read();

            if (done) {
                controller.close();
                controller.byobRequest?.respond(0);
            } else {
                controller.enqueue(value);
            }
        },
        cancel: reason => reader.cancel(reason),
    });
}

async function fetchFileURI({ method, signal, url }) {
    // Cut before decoding: %3F and %23 are characters of the file name.
    const [ encodedPath ] = url.slice('file://'.length).split(/[?#]/, 1);
    let filePath = decodeURIComponent(encodedPath);

    // The URL class writes a Windows path as file:///C:/foo.
    if (core.platform === 'windows' && /^\/[a-z]:/i.test(filePath)) {
        filePath = filePath.slice(1);
    }

    let fh;

    try {
        fh = await tjs.open(filePath, 'r');
    } catch {
        throw new TypeError(`File not found: ${filePath}`);
    }

    if (signal?.aborted) {
        await fh.close();

        throw signal.reason;
    }

    let body = null;

    if (method === 'HEAD') {
        await fh.close();
    } else {
        body = signal ? abortableStream(fh.readable, signal) : fh.readable;
    }

    return new Response(body, {
        status: 200,
        statusText: 'OK',
        url,
    });
}

// The input has to be ASCII, like every serialized URL.
// https://url.spec.whatwg.org/#percent-decode
function percentDecode(input) {
    const bytes = new TextEncoder().encode(input);
    let length = 0;
    let end = 0;

    for (const { index } of input.matchAll(/%[0-9a-f]{2}/gi)) {
        bytes.copyWithin(length, end, index);
        length += index - end;
        end = index + 3;
        bytes[length++] = parseInt(input.slice(index + 1, end), 16);
    }

    bytes.copyWithin(length, end);

    return bytes.subarray(0, length + bytes.length - end);
}

// https://fetch.spec.whatwg.org/#data-url-processor
async function fetchDataURI({ method, url }) {
    // Format: data:[<mediatype>][;base64],<data>[#<fragment>]
    const [ afterScheme ] = url.slice(5).split('#', 1); // strip "data:"
    const commaIdx = afterScheme.indexOf(',');

    if (commaIdx === -1) {
        throw new TypeError('Invalid data URI');
    }

    const meta = afterScheme.slice(0, commaIdx).trim();
    const base64Marker = /; *base64$/i;
    const type = meta.replace(base64Marker, '');
    const mimeType = parseMimeType(type.startsWith(';') ? `text/plain${type}` : type);

    let bytes = percentDecode(afterScheme.slice(commaIdx + 1));

    if (base64Marker.test(meta)) {
        // Without ignoreBOM, a BOM would be dropped instead of being refused.
        const encoded = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

        try {
            bytes = Uint8Array.fromBase64(encoded);
        } catch (e) {
            throw new TypeError('Invalid data URI: the data is not valid Base64', { cause: e });
        }
    }

    return new Response(method === 'HEAD' ? null : bytes, {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': mimeType ? serializeMimeType(mimeType) : 'text/plain;charset=US-ASCII' },
    });
}

// What a request fails with when its body stream failed. An AbortError stays
// one: https://fetch.spec.whatwg.org/#http-network-fetch
function requestBodyError(error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
        return error;
    }

    return new TypeError('Network request failed: the request body stream failed', { cause: error });
}

// The client sends the length of the body it was given. The caller's own
// Content-Length header has to agree with that, and tells the length of a stream.
// Without a body it says nothing. Returns undefined if there is no header.
function declaredLength(request) {
    const value = request.headers.get('content-length');

    if (value === null) {
        return undefined;
    }

    const length = /^\d+$/.test(value) ? Number(value) : NaN;

    if (!Number.isSafeInteger(length)) {
        throw new TypeError(`Network request failed: invalid Content-Length header: "${value}"`);
    }

    if (request.bodySize > 0 && request.bodySize !== length) {
        throw lengthMismatchError();
    }

    return length;
}

function lengthMismatchError() {
    return new TypeError('Network request failed: the request body is not as long as its Content-Length header says');
}

// There is no cache here, but there may be one on the way to the server.
// https://fetch.spec.whatwg.org/#http-network-or-cache-fetch
function addCacheHeaders(client, { cache, headers }) {
    const add = (name, value) => headers.has(name) || client.setRequestHeader(name, value);

    if (cache === 'no-cache') {
        add('cache-control', 'max-age=0');
    } else if (cache === 'no-store' || cache === 'reload') {
        add('pragma', 'no-cache');
        add('cache-control', 'no-cache');
    }
}

// Keep strong references to active clients to prevent premature GC
const activeClients = new Set();

// Perform the HTTP request. Resolves with a Response once the response headers
// arrive.
function sendRequest(request, opts) {
    const { allowInsecure, bodyBytes, streaming, contentLength } = opts;

    return new Promise(function(resolve, reject) {
        const client = new HttpClient();

        if (allowInsecure) {
            client.setAllowInsecure(true);
        }

        activeClients.add(client);

        let responseResolved = false;
        let streamController = null;
        let bodyReader = null;
        let responseStatus, responseUrl;
        let abortReason;
        const responseHeaders = new Headers();

        function abortClient(reason) {
            abortReason = reason;
            client.abort();
        }

        function onSignalAbort() {
            abortClient(request.signal.reason);

            // Whoever makes the body can stop then. A read that ends after this
            // finds no client to send to.
            bodyReader?.cancel(request.signal.reason).catch(() => {});
        }

        client.onstatus = function(status) {
            responseStatus = status;
        };

        client.onurl = function(url) {
            responseUrl = url;
        };

        client.onheader = function(name, value) {
            try {
                responseHeaders.append(name, value);
            } catch (_e) { /* ignore invalid headers */ }
        };

        client.onheadersend = function() {
            // Skip informational responses (1xx)
            if (responseStatus >= 100 && responseStatus < 200) {
                return;
            }

            responseResolved = true;

            let responseBody = null;

            // A server may send a body where there is none by definition. It is
            // received for nobody then, see ondata.
            // https://fetch.spec.whatwg.org/#concept-main-fetch
            if (request.method !== 'HEAD' && !nullBodyStatuses.has(responseStatus)) {
                responseBody = new ReadableStream({
                    type: 'bytes',
                    start(controller) {
                        streamController = controller;
                    },
                    cancel(reason) {
                        abortClient(reason);
                    }
                });
            }

            setTimeout(function() {
                resolve(createResponse(responseBody, {
                    status: responseStatus,
                    headers: responseHeaders,
                    url: responseUrl,
                    redirected: client.redirected,
                }));
            }, 0);
        };

        // Called for each body chunk
        client.ondata = function(chunk) {
            if (chunk && chunk.byteLength > 0 && streamController) {
                streamController.enqueue(new Uint8Array(chunk));
            }
        };

        // Called when request completes (success or error)
        client.oncomplete = function(error, reason) {
            activeClients.delete(client);

            if (request.signal) {
                request.signal.removeEventListener('abort', onSignalAbort);
            }

            if (error) {
                let failure;

                if (error === 'ABORTED') {
                    failure = abortReason;
                } else if (reason) {
                    failure = new TypeError(`Network request failed: ${reason}`);
                } else if (error === 'TIMED_OUT') {
                    failure = new TypeError('Network request timed out');
                } else {
                    failure = new TypeError('Network request failed');
                }

                if (!responseResolved) {
                    setTimeout(function() {
                        reject(failure);
                    }, 0);
                } else if (streamController) {
                    streamController.error(failure);
                    streamController = null;
                }
            } else {
                if (streamController) {
                    streamController.close();
                    // A BYOB read that waits only ends once it is answered.
                    streamController.byobRequest?.respond(0);
                    streamController = null;
                }
            }
        };

        // Configure client before opening the connection.
        if (request.credentials === 'include') {
            client.setEnableCookies(true);
        }

        client.redirectMode = request.redirect;

        for (const [ name, value ] of entriesToSend(request.headers)) {
            client.setRequestHeader(name, value);
        }

        addCacheHeaders(client, request);

        if (request.signal) {
            request.signal.addEventListener('abort', onSignalAbort);

            if (request.signal.aborted) {
                request.signal.removeEventListener('abort', onSignalAbort);
                activeClients.delete(client);
                reject(request.signal.reason);

                return;
            }
        }

        // Open the connection. Body handling depends on request type.
        if (streaming) {
            // Streaming body (ReadableStream)
            client.streaming = true;
            client.contentLength = contentLength ?? -1;

            bodyReader = request.body.getReader();

            let sent = 0;

            // After a redirect dropped the body, the client is the next
            // request's, which must not fail with it.
            function failBody(error) {
                if (client.streaming) {
                    abortClient(error);
                }
            }

            client.ondrain = function() {
                bodyReader.read().then(function({ value, done }) {
                    if (done) {
                        if (sent < contentLength) {
                            failBody(lengthMismatchError());

                            return;
                        }

                        client.sendData(null);
                    } else {
                        if (!(value instanceof Uint8Array)) {
                            failBody(new TypeError('ReadableStream body chunks must be Uint8Array'));

                            return;
                        }

                        sent += value.byteLength;

                        if (sent > contentLength) {
                            const error = lengthMismatchError();

                            bodyReader.cancel(error).catch(() => {});
                            failBody(error);

                            return;
                        }

                        client.sendData(value);
                    }
                }).catch(function(error) {
                    failBody(requestBodyError(error));
                });
            };

            client.open(request.method, request.url);
        } else if (bodyBytes) {
            client.open(request.method, request.url, bodyBytes);
        } else {
            client.open(request.method, request.url);
        }
    });
}

// With an integrity option, nobody may see a part of the body before all of it was checked.
// https://fetch.spec.whatwg.org/#concept-main-fetch
async function checkResponse(response, { integrity, signal }) {
    if (integrity === '') {
        return response;
    }

    if (response.body === null) {
        throw new TypeError('Network request failed: the response has no body to check with the integrity option');
    }

    const bytes = await response.bytes();

    await checkIntegrity(bytes, integrity);
    signal?.throwIfAborted();
    initBody(response, bytes);

    return response;
}

export function fetch(input, init) {
    return new Promise(function(resolve, reject) {
        // The caller may change init once we return, so whatever is needed later is read here.
        const request = new Request(input, init);
        const allowInsecure = !!init?.allowInsecure;
        const { protocol } = new URL(request.url);
        let fetchLocal = null;

        if (protocol === 'data:') {
            fetchLocal = fetchDataURI;
        } else if (protocol === 'file:') {
            fetchLocal = fetchFileURI;
        } else if (protocol !== 'http:' && protocol !== 'https:') {
            throw new TypeError(`Unsupported protocol: ${protocol}`);
        }

        const { signal } = request;

        // For as long as sendRequest() has not locked the body to read it.
        // https://fetch.spec.whatwg.org/#abort-fetch
        function onEarlyAbort() {
            request.body?.cancel(signal.reason).catch(() => {});
            reject(signal.reason);
        }

        if (signal?.aborted) {
            onEarlyAbort();

            return;
        }

        const contentLength = fetchLocal ? undefined : declaredLength(request);

        // The body is read asynchronously before the request is handed to
        // sendRequest(), so an abort fired in the meantime (even in the same
        // tick as fetch()) must be caught here; sendRequest() only starts
        // listening right before opening the connection. A file may take long
        // to open too.
        signal?.addEventListener('abort', onEarlyAbort);

        if (fetchLocal) {
            fetchLocal(request)
                .then(response => checkResponse(response, request))
                .then(resolve, reject)
                .finally(function() {
                    signal?.removeEventListener('abort', onEarlyAbort);
                });

            return;
        }

        const streaming = request.bodySize === -1;

        const bodyReady = request.bodySize > 0
            ? request.bytes()
            : Promise.resolve(null);

        bodyReady.then(function(bodyBytes) {
            signal?.removeEventListener('abort', onEarlyAbort);

            if (signal?.aborted) {
                return;
            }

            sendRequest(request, { allowInsecure, bodyBytes, streaming, contentLength })
                .then(response => checkResponse(response, request))
                .then(resolve, reject);
        }).catch(function(e) {
            signal?.removeEventListener('abort', onEarlyAbort);
            reject(e);
        });
    });
}
