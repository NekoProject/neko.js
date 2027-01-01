import core from 'tjs:internal/core';

import { toClampedInteger } from './blob.js';
import { defineEventAttribute, fireEvent } from './event-target.js';
import { isIterableObject, isValidHeaderName } from './fetch/headers.js';
import { asksForBasic, urlAuthorization } from './http-client.js';

const WS = core.WebSocket;

const SCHEMES = new Set([ 'ws:', 'wss:', 'http:', 'https:' ]);

// Has the Close frame go without a code. Must match src/ws-utils.h.
const kNoCode = 1005;

const FORBIDDEN_HEADERS = new Set([
    'connection',
    'upgrade',
    'host',
    'sec-websocket-accept',
    'sec-websocket-extensions',
    'sec-websocket-key',
    'sec-websocket-protocol',
    'sec-websocket-version',
]);

function validateHeaderName(name) {
    if (typeof name !== 'string' || name.length === 0) {
        throw new TypeError('Header name must be a non-empty string');
    }

    if (!isValidHeaderName(name)) {
        throw new TypeError(`Invalid header name: "${name}"`);
    }

    if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
        throw new TypeError(`Forbidden header name: "${name}"`);
    }
}

function validateHeaderValue(value) {
    if (typeof value !== 'string') {
        throw new TypeError('Header value must be a string');
    }

    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0a-\x1f\x7f]/.test(value)) {
        throw new TypeError(`Invalid header value: "${value}"`);
    }
}

// Null stands for no protocols, as undefined does.
function parseProtocols(value) {
    if (value === undefined || value === null) {
        return [];
    }

    const protocols = typeof value === 'object' && Symbol.iterator in value ? [ ...value ] : [ value ];

    return protocols.map(protocol => `${protocol}`);
}

// A subprotocol is a token, like a header name. They all go into one header, so a
// line break would let the rest be sent as headers of its own.
function validateProtocols(protocols) {
    // Like Node, which does not tell 'a' from 'A' here. The standard does.
    const unique = new Set(protocols.map(protocol => protocol.toLowerCase()));

    if (unique.size !== protocols.length || !protocols.every(isValidHeaderName)) {
        throw new DOMException('Invalid Sec-WebSocket-Protocol value', 'SyntaxError');
    }
}

function parseHeaders(headers) {
    const result = [];

    if (headers instanceof Headers) {
        headers.forEach((value, name) => {
            result.push([ name, value ]);
        });
    } else if (isIterableObject(headers)) {
        for (const entry of headers) {
            if (!Array.isArray(entry) || entry.length !== 2) {
                throw new TypeError('Header entries must be [name, value] pairs');
            }

            result.push([ String(entry[0]), String(entry[1]) ]);
        }
    } else if (headers !== null && typeof headers === 'object') {
        for (const [ name, value ] of Object.entries(headers)) {
            result.push([ name, String(value) ]);
        }
    } else {
        throw new TypeError('headers must be an object, Headers instance, or iterable of entries');
    }

    return result;
}

class WebSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    CONNECTING = 0;
    OPEN = 1;
    CLOSING = 2;
    CLOSED = 3;

    #ws;
    #binaryType = 'blob';
    #protocol = '';
    #url;
    #readyState;

    // The messages from the first Blob on that is still being read, so they are sent
    // in the order of the calls. { size, data }, where data is undefined for a Blob
    // that is not read yet.
    #waiting = [];
    // The arguments of a close() that waits for them.
    #closeArgs;

    constructor(url, protocolsOrOptions) {
        super();
        core.markUncloneable(this);

        const parsedUrl = URL.parse(url);

        if (parsedUrl === null || !SCHEMES.has(parsedUrl.protocol)) {
            throw new DOMException(`'${url}' is not a valid WebSocket URL.`, 'SyntaxError');
        }

        this.#url = parsedUrl.href;

        const isOptions = protocolsOrOptions !== null && typeof protocolsOrOptions === 'object' &&
            !(Symbol.iterator in protocolsOrOptions);
        const headers = isOptions ? protocolsOrOptions.headers : undefined;
        const protocols = parseProtocols(isOptions ? protocolsOrOptions.protocols : protocolsOrOptions);

        validateProtocols(protocols);

        const protocolStr = protocols.join(',') || null;

        const headerList = headers !== undefined && headers !== null ? parseHeaders(headers) : [];

        for (const [ name, value ] of headerList) {
            validateHeaderName(name);
            validateHeaderValue(value);
        }

        this.#connect(protocolStr, headerList);
        this.#readyState = WebSocket.CONNECTING;
    }

    #connect(protocols, headers) {
        const names = headers.map(([ name ]) => `${name}:`);
        const values = headers.map(([ , value ]) => value);
        const ws = new WS(this.#url, protocols, names, values);

        ws.onopen = protocol => {
            this.#protocol = protocol || '';
            this.#readyState = WebSocket.OPEN;
            fireEvent(this, new Event('open'));
        };

        ws.onmessage = data => {
            if (this.#readyState !== WebSocket.OPEN) {
                return;
            }

            let msg = data;

            if (typeof data !== 'string' && this.#binaryType === 'blob') {
                msg = new Blob([ data ]);
            }

            fireEvent(this, new MessageEvent('message', { data: msg }));
        };

        // The challenge is what a server that answered with a 401 asks for.
        ws.onerror = (reason, challenge) => {
            if (challenge !== undefined && asksForBasic(challenge) && this.#readyState === WebSocket.CONNECTING) {
                // Null the second time, when the headers have it.
                const authorization = urlAuthorization(this.#url, headers);

                if (authorization !== null) {
                    ws.onclose = null;
                    this.#connect(protocols, [ ...headers, [ 'Authorization', authorization ] ]);

                    return;
                }
            }

            this.#readyState = WebSocket.CLOSED;
            fireEvent(this, new ErrorEvent('error', { message: reason || '' }));
        };

        // The peer's Close frame came. It is answered once the messages are sent.
        ws.onclosing = () => {
            if (this.#readyState === WebSocket.OPEN) {
                this.#startClosing(kNoCode, '');
            }
        };

        ws.onclose = (code, reason, wasClean) => {
            this.#readyState = WebSocket.CLOSED;
            fireEvent(this, new CloseEvent('close', { code, reason, wasClean }));
        };

        this.#ws = ws;
    }

    get binaryType() {
        return this.#binaryType;
    }

    set binaryType(value) {
        if (![ 'arraybuffer', 'blob' ].includes(value)) {
            throw new Error(`Unsupported binaryType: ${value}`);
        }

        this.#binaryType = value;
    }

    get bufferedAmount() {
        return this.#waiting.reduce((amount, { size }) => amount + size, this.#ws.bufferedAmount);
    }

    get extensions() {
        return this.#ws.extensions;
    }

    get protocol() {
        return this.#protocol;
    }

    get readyState() {
        return this.#readyState;
    }

    get url() {
        return this.#url;
    }

    send(data) {
        if (arguments.length === 0) {
            throw new TypeError('WebSocket.send: 1 argument required');
        }

        const isBinary = data instanceof ArrayBuffer || ArrayBuffer.isView(data);

        if (!isBinary && !(data instanceof Blob)) {
            data = `${data}`;
        }

        if (this.#readyState === WebSocket.CONNECTING) {
            throw new DOMException('WebSocket is not open', 'InvalidStateError');
        }

        if (this.#readyState !== WebSocket.OPEN) {
            return;
        }

        if (data instanceof Blob) {
            this.#sendBlob(data);
        } else if (this.#waiting.length === 0) {
            this.#sendNow(data);
        } else if (isBinary) {
            // A copy, for the caller may change it before it is sent.
            const bytes = data instanceof ArrayBuffer ?
                new Uint8Array(data) :
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

            this.#waiting.push({ size: bytes.length, data: bytes.slice() });
        } else {
            this.#waiting.push({ size: new TextEncoder().encode(data).length, data });
        }
    }

    #sendNow(data) {
        if (typeof data === 'string') {
            this.#ws.sendText(data);
        } else if (data instanceof ArrayBuffer) {
            this.#ws.sendBinary(data);
        } else {
            this.#ws.sendBinary(data.buffer, data.byteOffset, data.byteLength);
        }
    }

    async #sendBlob(blob) {
        const message = { size: blob.size, data: undefined };

        this.#waiting.push(message);
        message.data = await blob.arrayBuffer();

        while (this.#waiting.length > 0 && this.#waiting[0].data !== undefined) {
            this.#sendNow(this.#waiting.shift().data);
        }

        if (this.#waiting.length === 0 && this.#closeArgs) {
            this.#ws.close(...this.#closeArgs);
        }
    }

    close(code, reason = '') {
        if (code !== undefined) {
            // `[Clamp] unsigned short` in Web IDL. Clamping can't make a code valid.
            code = toClampedInteger(code);
        }

        reason = `${reason}`;

        if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999)) {
            throw new DOMException('Invalid code value', 'InvalidAccessError');
        }

        if (new TextEncoder().encode(reason).length > 123) {
            throw new DOMException('Invalid reason value', 'SyntaxError');
        }

        if (this.#readyState === WebSocket.CLOSING || this.#readyState === WebSocket.CLOSED) {
            return;
        }

        this.#startClosing(code ?? (reason === '' ? kNoCode : 1000), reason);
    }

    #startClosing(...closeArgs) {
        this.#readyState = WebSocket.CLOSING;

        if (this.#waiting.length > 0) {
            this.#closeArgs = closeArgs;
        } else {
            this.#ws.close(...closeArgs);
        }
    }
}

const xhrProto = WebSocket.prototype;

defineEventAttribute(xhrProto, 'close');
defineEventAttribute(xhrProto, 'error');
defineEventAttribute(xhrProto, 'message');
defineEventAttribute(xhrProto, 'open');

Object.defineProperty(globalThis, 'WebSocket', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: WebSocket
});
