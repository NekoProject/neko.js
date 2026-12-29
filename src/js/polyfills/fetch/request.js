import core from 'tjs:internal/core';

import { cloneBody, copyBodySize, initBody, mixinBody, moveBody } from './body.js';
import { Headers, copyHeaders } from './headers.js';
import { isForbiddenMethod, isValidMethod, normalizeMethod } from './method.js';


export class Request {
    constructor(input, options = {}) {
        core.markUncloneable(this);

        const body = options.body ?? null;
        const inheritsBody = input instanceof Request && body === null && input.body !== null;

        if (input instanceof Request) {
            this.credentials = input.credentials;
            this.redirect = input.redirect;
            this.cache = input.cache;
            this.integrity = input.integrity;

            if (!options.headers) {
                this.headers = copyHeaders(input.headers);
            }

            this.method = input.method;
            this.mode = input.mode;
            this.signal = input.signal;
        }

        this.url = serializeUrl(input instanceof Request ? input.url : String(input));
        this.credentials = options.credentials || this.credentials || 'same-origin';
        this.redirect = options.redirect || this.redirect || 'follow';
        this.cache = options.cache || this.cache || 'default';
        this.integrity = `${options.integrity !== undefined ? options.integrity : this.integrity ?? ''}`;

        if (options.headers || !this.headers) {
            this.headers = new Headers(options.headers);
        }

        // Checked even if it comes from another Request, where it can be assigned to.
        this.method = checkMethod(options.method !== undefined ? options.method : this.method ?? 'GET');
        this.mode = options.mode || this.mode || null;
        this.signal = options.signal || this.signal || null;
        this.referrer = null;

        if ((this.method === 'GET' || this.method === 'HEAD') && (body !== null || inheritsBody)) {
            throw new TypeError('Body not allowed for GET or HEAD requests');
        }

        // A user-supplied ReadableStream body requires duplex: 'half' (spec
        // compliant). A stream inherited from another Request — via clone(), or
        // fetch() re-wrapping a Request argument — is an internal body and
        // carries no such requirement.
        if (options.body instanceof ReadableStream && options.duplex !== 'half') {
            throw new TypeError('ReadableStream body requires duplex: "half" option');
        }

        // Last, because a Request that could not be made leaves the other as it was.
        if (inheritsBody) {
            moveBody(input, this);
        } else {
            initBody(this, body);
        }
    }

    clone() {
        const body = cloneBody(this);
        const request = new Request(this, {
            method: body ? 'POST' : 'GET',
            body,
            duplex: body ? 'half' : undefined,
        });

        copyBodySize(this, request);

        // Not through the constructor, which refuses some methods: neko.serve hands its
        // handler a Request with whatever method the client sent.
        request.method = this.method;

        return request;
    }
}

mixinBody(Request.prototype);

// What is sent has to be the serialized URL: the string it was parsed from may
// have spaces and line breaks in it, which would end the request line.
function serializeUrl(url) {
    const parsed = URL.parse(url);

    if (!parsed) {
        throw new TypeError(`Failed to parse URL from ${url}`);
    }

    if (parsed.username || parsed.password) {
        throw new TypeError(`Request cannot be constructed from a URL that includes credentials: ${url}`);
    }

    return parsed.href;
}

function checkMethod(method) {
    method = String(method);

    if (!isValidMethod(method)) {
        throw new TypeError(`'${method}' is not a valid HTTP method.`);
    }

    if (isForbiddenMethod(method)) {
        throw new TypeError(`'${method}' HTTP method is unsupported.`);
    }

    return normalizeMethod(method);
}
