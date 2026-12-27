/* global tjs */

import core from 'tjs:internal/core';

import { HttpClient } from '../http-client.js';

import { Headers, normalizeName, normalizeValue } from './headers.js';
import { Request } from './request.js';
import { Response } from './response.js';

// HTTP/3 is handled entirely inside lws (native Alt-Svc discovery, QUIC-first
// racing on cold connects, fallback to TCP, and per-origin cooldown), so fetch
// itself is transport-agnostic — no h3 discovery, upgrade, or retry lives here.

// Make a file's stream fail with signal.reason when the signal aborts.
function abortableStream(stream, signal) {
    const reader = stream.getReader();
    let reading, onAbort;

    // Cancelling during a read would make the file's stream close it twice.
    async function cancel(reason) {
        await reading?.catch(() => {});
        await reader.cancel(reason);
    }

    const removeListener = () => signal.removeEventListener('abort', onAbort);

    reader.closed.then(removeListener, removeListener);

    return new ReadableStream({
        type: 'bytes',
        start(controller) {
            onAbort = () => {
                controller.error(signal.reason);
                cancel(signal.reason).catch(() => {});
            };

            signal.addEventListener('abort', onAbort);
        },
        async pull(controller) {
            reading = reader.read();

            const { value, done } = await reading;

            if (done) {
                controller.close();
                controller.byobRequest?.respond(0);
            } else {
                controller.enqueue(value);
            }
        },
        cancel,
    });
}

async function fetchFileURI(url, signal) {
    // Strip file:// prefix and decode. Handles both POSIX (file:///tmp/foo)
    // and Windows (file://C:\foo) paths.
    let filePath = decodeURIComponent(url.slice(7));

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

    return new Response(signal ? abortableStream(fh.readable, signal) : fh.readable, {
        status: 200,
        statusText: 'OK',
        url,
    });
}

async function fetchDataURI(url) {
    // Format: data:[<mediatype>][;base64],<data>
    const afterScheme = url.slice(5); // strip "data:"
    const commaIdx = afterScheme.indexOf(',');

    if (commaIdx === -1) {
        throw new TypeError('Invalid data URI');
    }

    const meta = afterScheme.slice(0, commaIdx);
    const encoded = afterScheme.slice(commaIdx + 1);
    const isBase64 = meta.endsWith(';base64');
    const mimeType = (isBase64 ? meta.slice(0, -7) : meta) || 'text/plain;charset=US-ASCII';

    let bytes;

    if (isBase64) {
        const binary = atob(encoded);

        bytes = new Uint8Array(binary.length);

        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
    } else {
        bytes = new TextEncoder().encode(decodeURIComponent(encoded));
    }

    return new Response(bytes, {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': mimeType },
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

// Keep strong references to active clients to prevent premature GC
const activeClients = new Set();

// Perform the HTTP request. Resolves with a Response once the response headers
// arrive.
function sendRequest(request, init, opts) {
    const { bodyBytes, streaming } = opts;

    return new Promise(function(resolve, reject) {
        const client = new HttpClient();

        if (init?.allowInsecure) {
            client.setAllowInsecure(true);
        }

        activeClients.add(client);

        let responseResolved = false;
        let streamController = null;
        let responseStatus, responseUrl;
        let abortReason;
        const responseHeaders = new Headers();

        function abortClient(reason) {
            abortReason = reason;
            client.abort();
        }

        function onSignalAbort() {
            abortClient(request.signal.reason);
        }

        // Create ReadableStream for response body
        const responseBody = new ReadableStream({
            start(controller) {
                streamController = controller;
            },
            cancel(reason) {
                abortClient(reason);
            }
        });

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

            setTimeout(function() {
                resolve(new Response(responseBody, {
                    status: responseStatus,
                    statusText: '',
                    headers: responseHeaders,
                    url: responseUrl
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
                    if (streamController) {
                        try {
                            streamController.error(failure);
                        } catch (_e) { /* already errored/closed */ }

                        streamController = null;
                    }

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
                    streamController = null;
                }
            }
        };

        // Configure client before opening the connection.
        if (request.credentials === 'include') {
            client.setEnableCookies(true);
        }

        client.redirectMode = request.redirect;

        if (init && typeof init.headers === 'object' && !(init.headers instanceof Headers) &&
            !Array.isArray(init.headers)) {
            const names = [];

            Object.getOwnPropertyNames(init.headers).forEach(function(name) {
                names.push(normalizeName(name));
                client.setRequestHeader(name, normalizeValue(init.headers[name]));
            });
            request.headers.forEach(function(value, name) {
                if (names.indexOf(name) === -1) {
                    client.setRequestHeader(name, value);
                }
            });
        } else {
            request.headers.forEach(function(value, name) {
                client.setRequestHeader(name, value);
            });
        }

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

            const reader = request.body.getReader();

            // After a redirect dropped the body, the client is the next
            // request's, which must not fail with it.
            function failBody(error) {
                if (client.streaming) {
                    abortClient(error);
                }
            }

            client.ondrain = function() {
                reader.read().then(function({ value, done }) {
                    if (done) {
                        client.sendData(null);
                    } else {
                        if (!(value instanceof Uint8Array)) {
                            failBody(new TypeError('ReadableStream body chunks must be Uint8Array'));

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

export function fetch(input, init) {
    let rawUrl;

    if (input instanceof Request) {
        rawUrl = input.url;
    } else {
        try {
            // Replaces the input, so that Request doesn't convert it again.
            rawUrl = input = String(input);
        } catch (e) {
            return Promise.reject(e);
        }
    }

    let fetchLocal = null;

    if (rawUrl.startsWith('data:')) {
        fetchLocal = fetchDataURI;
    } else if (rawUrl.startsWith('file:')) {
        fetchLocal = fetchFileURI;
    } else {
        let tmpUrl;

        try {
            tmpUrl = new URL(rawUrl);
        } catch (e) {
            return Promise.reject(e);
        }

        const { protocol } = tmpUrl;

        if (protocol !== 'http:' && protocol !== 'https:') {
            return Promise.reject(new TypeError(`Unsupported protocol: ${protocol}`));
        }
    }

    return new Promise(function(resolve, reject) {
        let request;

        try {
            request = new Request(input, init);
        } catch (e) {
            return reject(e);
        }

        const { signal } = request;

        if (signal && signal.aborted) {
            return reject(signal.reason);
        }

        // The body is read asynchronously before the request is handed to
        // sendRequest(), so an abort fired in the meantime (even in the same
        // tick as fetch()) must be caught here; sendRequest() only starts
        // listening right before opening the connection. A file may take long
        // to open too.
        function onEarlyAbort() {
            reject(signal.reason);
        }

        signal?.addEventListener('abort', onEarlyAbort);

        if (fetchLocal) {
            fetchLocal(rawUrl, signal).then(resolve, reject).finally(function() {
                signal?.removeEventListener('abort', onEarlyAbort);
            });

            return;
        }

        const streaming = request.bodySize === -1;

        const bodyReady = request.bodySize > 0
            ? request.arrayBuffer().then(buf => new Uint8Array(buf))
            : Promise.resolve(null);

        bodyReady.then(function(bodyBytes) {
            signal?.removeEventListener('abort', onEarlyAbort);

            if (signal?.aborted) {
                if (streaming) {
                    request.body.cancel(signal.reason).catch(() => {});
                }

                reject(signal.reason);

                return;
            }

            sendRequest(request, init, { bodyBytes, streaming }).then(resolve, reject);
        }).catch(function(e) {
            signal?.removeEventListener('abort', onEarlyAbort);
            reject(e);
        });
    });
}
