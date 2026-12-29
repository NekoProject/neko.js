import core from 'tjs:internal/core';

import { defineEventAttribute } from './event-target.js';
import { extractBody } from './fetch/body.js';
import { Headers, isValidHeaderName, isValidHeaderValue, trimHeaderValue } from './fetch/headers.js';
import { isForbiddenMethod, isValidMethod, normalizeMethod } from './fetch/method.js';
import { HttpClient, isHttpUrl } from './http-client.js';


// Extract the charset parameter from a MIME type string (e.g. the value of a
// Content-Type header or the argument to overrideMimeType). Mirrors the
// pragmatic getBoundary() helper in fetch/body.js. The leading ';' keeps a bare
// "charset=…" (no type/subtype) from matching, approximating the spec's
// "parse failure → application/octet-stream" (which carries no charset).
function getCharset(mimeType) {
    const match = /;\s*charset=(?:"([^"]+)"|([^;]+))/i.exec(mimeType);

    if (!match) {
        return null;
    }

    return (match[1] ?? match[2]).trim();
}


function statusTextForCode(code) {
    switch (code) {
        case 100: return 'Continue';
        case 101: return 'Switching Protocols';
        case 200: return 'OK';
        case 201: return 'Created';
        case 202: return 'Accepted';
        case 204: return 'No Content';
        case 206: return 'Partial Content';
        case 301: return 'Moved Permanently';
        case 302: return 'Found';
        case 303: return 'See Other';
        case 304: return 'Not Modified';
        case 307: return 'Temporary Redirect';
        case 308: return 'Permanent Redirect';
        case 400: return 'Bad Request';
        case 401: return 'Unauthorized';
        case 403: return 'Forbidden';
        case 404: return 'Not Found';
        case 405: return 'Method Not Allowed';
        case 408: return 'Request Timeout';
        case 409: return 'Conflict';
        case 410: return 'Gone';
        case 413: return 'Payload Too Large';
        case 415: return 'Unsupported Media Type';
        case 429: return 'Too Many Requests';
        case 500: return 'Internal Server Error';
        case 502: return 'Bad Gateway';
        case 503: return 'Service Unavailable';
        case 504: return 'Gateway Timeout';
        default: return '';
    }
}


class XMLHttpRequest extends EventTarget {
    static UNSENT = 0;
    static OPENED = 1;
    static HEADERS_RECEIVED = 2;
    static LOADING = 3;
    static DONE = 4;
    UNSENT = 0;
    OPENED = 1;
    HEADERS_RECEIVED = 2;
    LOADING = 3;
    DONE = 4;

    #readyState = XMLHttpRequest.UNSENT;
    #status = 0;
    #statusText = '';
    #responseURL = '';
    #responseHeaders = new Headers();
    #responseBody = new Uint8Array(0);
    #responseBlob = null;
    #failed = false; // Whether the request that is DONE had an error or a timeout
    #responseJson = undefined; // Set when response is first read as JSON
    #contentLength = -1;
    #responseType = '';
    #overrideMimeType = null;
    #timeout = 0;
    #withCredentials = false;
    #method = '';
    #url = '';
    #client = null;
    #hasContentType = false;
    #sending = false; // From send() until the request has completed
    #openCount = 0; // Which request this is, also after abort() cleared #client

    constructor() {
        super();
        core.markUncloneable(this);
    }

    #createClient() {
        const client = new HttpClient();

        // An aborted client still reports what it had already read. That must not
        // reach the request of the next open().
        const ifCurrent = callback => (...args) => {
            if (this.#client === client) {
                callback(...args);
            }
        };

        client.onstatus = ifCurrent(status => {
            this.#status = status;
            this.#statusText = statusTextForCode(status);
        });

        client.onurl = ifCurrent(url => {
            this.#responseURL = url;
        });

        client.onheader = ifCurrent((name, value) => {
            try {
                this.#responseHeaders.append(name, value);
            } catch {
                return; // not a valid header
            }

            if (name.toLowerCase() === 'content-length') {
                this.#contentLength = parseInt(value, 10);
            }
        });

        client.onheadersend = ifCurrent(() => {
            this.#setReadyState(XMLHttpRequest.HEADERS_RECEIVED);
        });

        client.ondata = ifCurrent(chunk => {
            if (this.#readyState === XMLHttpRequest.HEADERS_RECEIVED) {
                this.#setReadyState(XMLHttpRequest.LOADING);

                // A listener called abort() or open().
                if (this.#client !== client) {
                    return;
                }
            }

            // Accumulate body data
            const oldBody = this.#responseBody;
            const newChunk = new Uint8Array(chunk);
            const newBody = new Uint8Array(oldBody.length + newChunk.length);

            newBody.set(oldBody);
            newBody.set(newChunk, oldBody.length);
            this.#responseBody = newBody;

            const lengthComputable = this.#contentLength > 0;

            this.dispatchEvent(new ProgressEvent('progress', {
                lengthComputable,
                loaded: this.#responseBody.length,
                total: lengthComputable ? this.#contentLength : 0
            }));
        });

        client.oncomplete = ifCurrent(error => {
            const openCount = this.#openCount;

            this.#sending = false;
            this.#failed = Boolean(error);

            if (error) {
                this.#resetResponse();
            }

            this.#setReadyState(XMLHttpRequest.DONE);

            // A listener called open(): the events below would pass for the next request's.
            if (this.#openCount !== openCount) {
                return;
            }

            if (error) {
                if (error === 'TIMED_OUT') {
                    this.dispatchEvent(new Event('timeout'));
                } else {
                    this.dispatchEvent(new Event('error'));
                }
            } else {
                this.dispatchEvent(new Event('load'));
            }

            this.dispatchEvent(new Event('loadend'));
        });

        if (this.#timeout > 0) {
            client.timeout = this.#timeout;
        }

        client.setUseUrlCredentials(true);

        this.#client = client;
    }

    #resetResponse() {
        this.#status = 0;
        this.#statusText = '';
        this.#responseURL = '';
        this.#responseHeaders = new Headers();
        this.#responseBody = new Uint8Array(0);
        this.#responseBlob = null;
        this.#responseJson = undefined;
        this.#contentLength = -1;
    }

    #setReadyState(state) {
        if (this.#readyState !== state) {
            this.#readyState = state;
            this.dispatchEvent(new Event('readystatechange'));
        }
    }

    // Decode the accumulated response body as text using the final charset
    // (https://xhr.spec.whatwg.org/#final-charset): an overrideMimeType()
    // charset wins, otherwise the response's own Content-Type is used, and an
    // unknown/unsupported label falls back to UTF-8.
    #decodeText() {
        const label = getCharset(this.#overrideMimeType ?? '') ??
            getCharset(this.getResponseHeader('content-type') ?? '');

        if (label) {
            try {
                return new TextDecoder(label).decode(this.#responseBody);
            } catch {
                // Unknown/unsupported encoding label: fall through to UTF-8.
            }
        }

        return new TextDecoder().decode(this.#responseBody);
    }

    #getBlob() {
        if (this.#readyState !== XMLHttpRequest.DONE || this.#failed) {
            return null;
        }

        // https://xhr.spec.whatwg.org/#final-mime-type, but not normalized, like the type
        // of response.blob().
        this.#responseBlob ??= new Blob([ this.#responseBody ], {
            type: (this.#overrideMimeType ?? this.getResponseHeader('content-type')) || 'text/xml'
        });

        return this.#responseBlob;
    }

    // https://xhr.spec.whatwg.org/#json-response: null if the body is not JSON,
    // else the same value on every read. The charset of the response and of
    // overrideMimeType() don't apply, JSON is always UTF-8.
    #getJson() {
        if (this.#readyState !== XMLHttpRequest.DONE) {
            return null;
        }

        if (this.#responseJson === undefined) {
            try {
                this.#responseJson = JSON.parse(new TextDecoder().decode(this.#responseBody));
            } catch {
                this.#responseJson = null;
            }
        }

        return this.#responseJson;
    }

    get readyState() {
        return this.#readyState;
    }

    get response() {
        // Unlike the other types, an empty body gives a string and a Blob too.
        if (this.#responseType === '' || this.#responseType === 'text') {
            return this.#decodeText();
        }

        if (this.#responseType === 'blob') {
            return this.#getBlob();
        }

        if (this.#responseBody.length === 0) {
            return null;
        }

        switch (this.#responseType) {
            case 'arraybuffer':
                return this.#responseBody.buffer.slice(
                    this.#responseBody.byteOffset,
                    this.#responseBody.byteOffset + this.#responseBody.byteLength
                );

            case 'json':
                return this.#getJson();
            default:
                return null;
        }
    }

    get responseText() {
        return this.#decodeText();
    }

    set responseType(value) {
        this.#responseType = value;
    }

    get responseType() {
        return this.#responseType;
    }

    get responseURL() {
        return this.#responseURL;
    }

    get status() {
        return this.#status;
    }

    get statusText() {
        return this.#statusText;
    }

    set timeout(value) {
        this.#timeout = value;

        if (this.#client) {
            this.#client.timeout = value;
        }
    }

    get timeout() {
        return this.#timeout;
    }

    get upload() {
        // TODO: not implemented.
        return undefined;
    }

    set withCredentials(value) {
        this.#withCredentials = !!value;
    }

    get withCredentials() {
        return this.#withCredentials;
    }

    abort() {
        const client = this.#client;

        // Cleared first: an abort listener may open() the next request.
        this.#client = null;

        if (this.#sending) {
            this.#sending = false;
            this.#readyState = XMLHttpRequest.UNSENT;
            this.#resetResponse();
            this.dispatchEvent(new Event('abort'));
            this.dispatchEvent(new Event('loadend'));
        }

        // Last, because it runs pending microtasks, which may use this object.
        client?.abort();
    }

    getAllResponseHeaders() {
        const lines = Array.from(this.#responseHeaders, ([ name, value ]) => `${name}: ${value}\r\n`);

        return lines.length > 0 ? lines.join('') : null;
    }

    getResponseHeader(name) {
        return isValidHeaderName(name) ? this.#responseHeaders.get(name) : null;
    }

    open(method, url, async = true, username = null, password = null) {
        method = String(method);

        if (!isValidMethod(method)) {
            throw new DOMException(`'${method}' is not a valid HTTP method.`, 'SyntaxError');
        }

        if (isForbiddenMethod(method)) {
            throw new DOMException(`'${method}' HTTP method is unsupported.`, 'SecurityError');
        }

        const parsedUrl = URL.parse(url);

        if (parsedUrl === null) {
            throw new DOMException(`'${url}' is not a valid URL.`, 'SyntaxError');
        }

        if (async === false) {
            throw new TypeError('Synchronous XHR is not supported');
        }

        if (username !== null) {
            parsedUrl.username = username;
        }

        if (password !== null) {
            parsedUrl.password = password;
        }

        // Not with abort(): microtasks could use this object before the caller goes on to send().
        this.#client?.cancel();

        // Reset state for reuse
        this.#readyState = XMLHttpRequest.UNSENT;
        this.#resetResponse();
        this.#method = normalizeMethod(method);
        this.#url = parsedUrl.href;
        this.#hasContentType = false;
        this.#sending = false;
        this.#openCount++;

        // Create a fresh HttpClient for each request
        this.#createClient();
        this.#setReadyState(XMLHttpRequest.OPENED);
    }

    overrideMimeType(mimeType) {
        // https://xhr.spec.whatwg.org/#the-overridemimetype()-method
        if (this.#readyState === XMLHttpRequest.LOADING ||
            this.#readyState === XMLHttpRequest.DONE) {
            throw new DOMException(
                'overrideMimeType cannot be called in the LOADING or DONE state',
                'InvalidStateError'
            );
        }

        this.#overrideMimeType = String(mimeType);
    }

    send(body) {
        const client = this.#client;
        let source = null;

        if (client === null) {
            throw new DOMException('send() needs a request made with open()', 'InvalidStateError');
        }

        // Not in open(), which callers may set withCredentials after.
        client.setEnableCookies(this.#withCredentials);

        if (this.#method === 'GET' || this.#method === 'HEAD') {
            body = null;
        }

        if (body instanceof ReadableStream) {
            throw new Error('Unsupported payload type');
        }

        if (body !== null && body !== undefined) {
            const extracted = extractBody(body);

            source = extracted.source;

            if (extracted.type !== null && !this.#hasContentType) {
                this.setRequestHeader('Content-Type', extracted.type);
            }
        }

        this.#sending = true;
        this.dispatchEvent(new Event('loadstart'));

        if (!isHttpUrl(this.#url)) {
            queueMicrotask(() => client.oncomplete('UNSUPPORTED_SCHEME'));
        } else if (source instanceof Blob) {
            source.arrayBuffer().then(buffer => this.#start(client, new Uint8Array(buffer)));
        } else {
            this.#start(client, source);
        }
    }

    #start(client, bytes) {
        // Since send(), a listener or the caller may have called abort() or open().
        if (this.#client === client) {
            client.open(this.#method, this.#url, bytes);
        }
    }

    setRequestHeader(name, value) {
        name = String(name);
        value = trimHeaderValue(value);

        if (!isValidHeaderName(name) || !isValidHeaderValue(value)) {
            throw new DOMException('Invalid header name or value', 'SyntaxError');
        }

        if (name.toLowerCase() === 'content-type') {
            this.#hasContentType = true;
        }

        return this.#client.setRequestHeader(name, value);
    }
}

const xhrProto = XMLHttpRequest.prototype;

defineEventAttribute(xhrProto, 'abort');
defineEventAttribute(xhrProto, 'error');
defineEventAttribute(xhrProto, 'load');
defineEventAttribute(xhrProto, 'loadend');
defineEventAttribute(xhrProto, 'loadstart');
defineEventAttribute(xhrProto, 'progress');
defineEventAttribute(xhrProto, 'readystatechange');
defineEventAttribute(xhrProto, 'timeout');

Object.defineProperty(globalThis, 'XMLHttpRequest', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: XMLHttpRequest
});
