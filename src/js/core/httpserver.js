import core from 'tjs:internal/core';

import { caToPem } from './tls-ca.js';

const HttpServer = core.HttpServer;

// Headers that say how the client is to read the response. The server decides that: if a handler did, eg,
// with those of a response it passes on, the client would look for the end in the wrong place.
const kFramingHeaders = new Set([ 'transfer-encoding', 'connection', 'content-length', 'keep-alive' ]);

// Headers about an HTTP/1.1 connection. Over HTTP/2 and HTTP/3 clients refuse a response that has one
// (RFC 9113 §8.2.2, RFC 9114 §4.2). The list is the one of Node's http2.
const kConnectionHeaders = new Set([
    'connection', 'http2-settings', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade',
]);

// uri-host [ ":" port ] (RFC 9110 §7.2). Any other character could make a part of the path from the rest of
// the host, or of the query from the path.
const kAuthority = /^(?:[\w.~!$&'()*+,;=%-]+|\[[\da-f:.]+\])(?::\d*)?$/i;

// Pending WebSocket upgrade IDs are attached to the Request handed to the user.
// Request is a foreign class we don't own, so a WeakMap is used rather than a
// `#private` field on a wrapper.
const wsUpgrades = new WeakMap();

// Native error message prefixes; must match src/httpserver.c.
const kQuicListenerError = 'failed to create HTTP/3 (QUIC) listener';
const kVhostError = 'failed to create HTTP server vhost';

const kH3MaxAttempts = 16;
const kDynamicPortMin = 49152;
const kDynamicPortMax = 65535;

// With http3 and port 0 the OS picks the TCP port and the QUIC listener must
// bind UDP on that same number, which can fail (the UDP port is taken, or on
// Windows sits in an excluded port range). Port 0 would keep handing out nearby
// ports, so retry on random ports from the dynamic range instead.
function createHandle(opts) {
    if (!opts.http3 || opts.port !== 0) {
        return new HttpServer(opts);
    }

    for (let attempt = 1; ; attempt++) {
        try {
            return new HttpServer(opts);
        } catch (e) {
            const msg = String(e?.message);
            const retryable = msg.startsWith(kQuicListenerError) || (opts.port !== 0 && msg.startsWith(kVhostError));

            if (!retryable || attempt >= kH3MaxAttempts) {
                throw e;
            }

            opts.port = kDynamicPortMin + Math.floor(Math.random() * (kDynamicPortMax - kDynamicPortMin + 1));
        }
    }
}

class Server {
    #handle;
    #handler;
    #isTLS;
    #closed = false;
    #closedPromise;
    #streamControllers = new Map();
    #responseReaders = new Map();

    constructor(options) {
        if (typeof options === 'function') {
            options = { fetch: options };
        }

        const { fetch: handler, port = 0, listenIp = '0.0.0.0', websocket, tls, http3 = false } = options;

        if (typeof handler !== 'function') {
            throw new TypeError('fetch handler must be a function');
        }

        this.#handler = handler;

        const { promise, resolve } = Promise.withResolvers();

        this.#closedPromise = promise;

        let certPem = null;
        let keyPem = null;
        let caPem = null;
        let passphrase = null;
        let requestCert = false;
        let alpn = null;

        if (tls) {
            if (typeof tls.cert !== 'string' || typeof tls.key !== 'string') {
                throw new TypeError('tls.cert and tls.key must be strings containing PEM data');
            }

            certPem = tls.cert;
            keyPem = tls.key;
            caPem = caToPem(tls.ca) ?? null;
            passphrase = tls.passphrase ?? null;
            requestCert = !!tls.requestCert;

            // Optional ALPN protocol list to advertise (string or array),
            // e.g. 'h2' to require HTTP/2. Defaults to lws's "h2,http/1.1".
            if (tls.alpn) {
                alpn = Array.isArray(tls.alpn) ? tls.alpn.join(',') : tls.alpn;
            }
        }

        // Also serve HTTP/3 over QUIC (UDP) on the same port; the TCP vhost
        // advertises it to clients via an Alt-Svc header. QUIC is always
        // TLS 1.3, so it needs the tls option.
        if (http3 && !tls) {
            throw new TypeError('http3 requires the tls option (cert and key)');
        }

        this.#isTLS = !!tls;

        const onRequest = (
            requestId, method, url, headersArr, bodyBuffer, remoteAddr, isWsUpgrade, isStreaming, httpVersion,
        ) => {
            if (isWsUpgrade) {
                this.#handleWsUpgrade(requestId, method, url, headersArr, remoteAddr, httpVersion);
            } else {
                this.#handleRequest(
                    requestId, method, url, headersArr, bodyBuffer, remoteAddr, isStreaming, httpVersion,
                );
            }
        };

        const onBodyChunk = (requestId, chunk, aborted) => {
            const controller = this.#streamControllers.get(requestId);

            if (!controller) {
                return;
            }

            if (chunk) {
                controller.enqueue(new Uint8Array(chunk));
            } else {
                if (aborted === true) {
                    controller.error(new TypeError('Request body aborted'));
                } else {
                    controller.close();
                }

                this.#streamControllers.delete(requestId);
            }
        };

        this.#handle = createHandle({
            port,
            listenIp,
            onRequest,
            onBodyChunk,
            // Runs inside an lws close callback, so the body's cancel() (user code)
            // is deferred to a later event-loop turn.
            onRequestClose: requestId => {
                const reader = this.#responseReaders.get(requestId);

                if (reader) {
                    setTimeout(() => Server.#cancelReader(reader), 0);
                }
            },
            // onClose runs inside lws's vhost teardown (PROTOCOL_DESTROY). Resolving
            // there would run the awaiting code, which may create a new server,
            // re-entrantly inside lws, so resolve on a later event-loop turn.
            onClose: () => setTimeout(resolve, 0),
            wsEnabled: !!websocket,
            wsOpen: websocket?.open ?? null,
            wsMessage: websocket?.message ?? null,
            wsClose: websocket?.close ?? null,
            wsError: websocket?.error ?? null,
            certPem,
            keyPem,
            caPem,
            passphrase,
            requestCert,
            alpn,
            http3: !!http3,
        });
    }

    get port() {
        return this.#handle.port;
    }

    async close() {
        if (!this.#closed) {
            this.#closed = true;
            this.#handle.close();

            // The native callbacks are released now, so cancel in-flight response
            // bodies here: one whose pull() never settles would otherwise never stop.
            for (const reader of this.#responseReaders.values()) {
                Server.#cancelReader(reader);
            }

            // Likewise request bodies still streaming in will never end now.
            for (const controller of this.#streamControllers.values()) {
                controller.error(new TypeError('Request body aborted'));
            }

            this.#streamControllers.clear();
        }

        await this.#closedPromise;
    }

    [Symbol.asyncDispose]() {
        return this.close();
    }

    upgrade(request, options) {
        const upgradeId = wsUpgrades.get(request);

        // eslint-disable-next-line eqeqeq
        if (upgradeId == null) {
            return false;
        }

        const data = options?.data ?? null;
        const headers = options?.headers;

        let headerNames = null;
        let headerValues = null;

        if (headers) {
            headerNames = [];
            headerValues = [];

            if (headers instanceof Headers) {
                headers.forEach((value, name) => {
                    headerNames.push(name + ':');
                    headerValues.push(value);
                });
            } else if (typeof headers === 'object') {
                for (const [ name, value ] of Object.entries(headers)) {
                    headerNames.push(name + ':');
                    headerValues.push(String(value));
                }
            }
        }

        return this.#handle.acceptUpgrade(upgradeId, data, headerNames, headerValues);
    }

    // The handshake is over once this has returned and the microtasks have run: a
    // handler that calls server.upgrade(req) or throws later comes too late to
    // change how it went.
    async #handleWsUpgrade(upgradeId, method, url, headersArr, remoteAddr, httpVersion) {
        const request = this.#createRequest(method, url, headersArr);

        if (!request) {
            this.#handle.refuseUpgrade(upgradeId, 400);

            return;
        }

        wsUpgrades.set(request, upgradeId);

        try {
            await this.#handler(request, { server: this, remoteAddress: remoteAddr, httpVersion });
        } catch (error) {
            // Often the only trace of it: nobody waits for an answer any more once the
            // upgrade was accepted or the connection closed.
            console.error(error);
            this.#handle.refuseUpgrade(upgradeId, 500);
        }
    }

    async #handleRequest(requestId, method, url, headersArr, bodyBuffer, remoteAddr, isStreaming, httpVersion) {
        try {
            let body = null;

            if (method !== 'GET' && method !== 'HEAD') {
                if (isStreaming) {
                    body = new ReadableStream({
                        start: controller => {
                            this.#streamControllers.set(requestId, controller);
                        },
                        // The rest of the body still comes in, for nobody.
                        cancel: () => {
                            this.#streamControllers.delete(requestId);
                        },
                    });
                } else if (bodyBuffer?.byteLength > 0) {
                    body = bodyBuffer;
                }
            }

            const request = this.#createRequest(method, url, headersArr, body);

            if (!request) {
                this.#sendError(requestId, 400, 'Bad Request');

                return;
            }

            // Call user handler.
            let response = this.#handler(request, { server: this, remoteAddress: remoteAddr, httpVersion });

            if (response instanceof Promise) {
                response = await response;
            }

            if (!(response instanceof Response)) {
                throw new TypeError('The fetch handler did not return a Response');
            }

            // Extract response data.
            const status = response.status;
            const isMux = httpVersion === '2' || httpVersion === '3';
            // Clients take what comes behind the headers of these for the next response (RFC 9112 §6.3).
            const isBodiless = method === 'HEAD' || status === 204 || status === 304;
            // They stand for a response that may have a body, and tell the length of that.
            const isForAnother = isBodiless && status !== 204;
            const responseHeaders = [];

            response.headers.forEach((value, name) => {
                const isFraming = kFramingHeaders.has(name) && !(isForAnother && name === 'content-length');
                const isIllegal = isMux && (kConnectionHeaders.has(name) || (name === 'te' && value !== 'trailers'));

                if (!isFraming && !isIllegal) {
                    responseHeaders.push([ name, value ]);
                }
            });

            if (response.body && response.bodySize < 0) {
                // Streaming: send headers first, then stream body chunks.
                if (isBodiless) {
                    // Nobody gets the body, which may be endless.
                    this.#handle.sendResponse(requestId, status, responseHeaders, null, false);
                    await response.body.cancel();

                    return;
                }

                // Before the headers go: it throws for a body in use, which is a 500 then.
                const reader = response.body.getReader();
                let headersSent = false;

                // sendHeaders and the map insert run in one turn, so a close either
                // makes sendHeaders fail or finds the reader in the map.
                try {
                    headersSent = this.#handle.sendHeaders(requestId, status, responseHeaders);
                } finally {
                    if (!headersSent) {
                        Server.#cancelReader(reader);
                    }
                }

                if (headersSent) {
                    await this.#streamBody(requestId, reader);
                }
            } else {
                // Buffered: read entire body and send at once.
                let body = null;

                // The one of a HEAD response isn't sent, but its length is.
                if (response.body && status !== 204 && status !== 304) {
                    const buf = await response.arrayBuffer();

                    body = new Uint8Array(buf);
                }

                // Without a body, 0 would be a wrong claim about the other one, and a 204 must not have a
                // length (RFC 9110 §8.6).
                const addLength = !!body?.byteLength || !isBodiless;

                this.#handle.sendResponse(requestId, status, responseHeaders, body, addLength);
            }
        } catch (error) {
            // Nobody else hears of it.
            console.error(error);

            // Does nothing if the client is gone.
            try {
                this.#sendError(requestId, 500, 'Internal Server Error');
            } catch {
                this.#handle.failResponse(requestId);
            }
        }
    }

    async #streamBody(requestId, reader) {
        this.#responseReaders.set(requestId, reader);

        try {
            while (true) {
                const { done, value } = await reader.read();

                // After a cancel (request or server closed) read() resolves
                // done too; sendBody then returns false and sends nothing.
                if (done) {
                    this.#handle.sendBody(requestId, null, true);
                    break;
                }

                if (!this.#handle.sendBody(requestId, value, false)) {
                    await Server.#cancelReader(reader);
                    break;
                }
            }
        } catch (error) {
            // Either the body failed or it has a chunk that isn't bytes. If the client is gone, that may well be
            // why, eg, for a response that passes on the body of the request.
            if (this.#handle.failResponse(requestId)) {
                console.error(error);
            }

            await Server.#cancelReader(reader);
        } finally {
            this.#responseReaders.delete(requestId);
        }
    }

    #sendError(requestId, status, text) {
        this.#handle.sendResponse(
            requestId, status, [ [ 'content-type', 'text/plain' ] ], new TextEncoder().encode(text), true,
        );
    }

    // Returns null for a request that no Request can be made of, which is up to the
    // client: lws checks neither the Host nor that every header name is a token.
    #createRequest(method, url, headersArr, body = null) {
        let request;

        try {
            const headers = Server.#parseHeaders(headersArr);
            const host = headers.get('host') || 'localhost';
            const scheme = this.#isTLS ? 'https' : 'http';

            // An upgrade gets here with any target.
            if (!kAuthority.test(host) || !url.startsWith('/')) {
                return null;
            }

            request = new Request(`${scheme}://${host}${url}`, {
                method: body ? 'POST' : 'GET',
                headers,
                body,
                duplex: body ? 'half' : undefined,
            });
        } catch {
            return null;
        }

        // The constructor changes some methods ('get' to 'GET') and refuses others
        // ('TRACE'), but the handler gets the one the client sent.
        request.method = method;

        return request;
    }

    static async #cancelReader(reader) {
        try {
            await reader.cancel();
        } catch {
            // The body's cancel() threw; the response is gone either way.
        }
    }

    static #parseHeaders(headersArr) {
        const headers = new Headers();

        for (let i = 0; i < headersArr.length; i += 2) {
            headers.append(headersArr[i], headersArr[i + 1]);
        }

        return headers;
    }
}

export function serve(options) {
    return new Server(options);
}
