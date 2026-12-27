import { cloneBody, copyBodySize, initBody, mixinBody, takeBodyStream } from './body.js';
import { Headers } from './headers.js';
import { isForbiddenMethod, isValidMethod, normalizeMethod } from './method.js';


export class Request {
    constructor(input, options = {}) {
        let body = options.body ?? null;
        let bodySource = null;

        if (input instanceof Request) {
            if (input.bodyUsed) {
                throw new TypeError('Already read');
            }

            this.credentials = input.credentials;
            this.redirect = input.redirect;

            if (!options.headers) {
                this.headers = new Headers(input.headers);
            }

            this.method = input.method;
            this.mode = input.mode;
            this.signal = input.signal;

            if (body === null && input.body !== null) {
                body = takeBodyStream(input);
                bodySource = input;
            }
        }

        this.url = serializeUrl(input instanceof Request ? input.url : String(input));
        this.credentials = options.credentials || this.credentials || 'same-origin';
        this.redirect = options.redirect || this.redirect || 'follow';

        if (options.headers || !this.headers) {
            this.headers = new Headers(options.headers);
        }

        // Checked even if it comes from another Request, where it can be assigned to.
        this.method = checkMethod(options.method !== undefined ? options.method : this.method ?? 'GET');
        this.mode = options.mode || this.mode || null;
        this.signal = options.signal || this.signal || null;
        this.referrer = null;

        if ((this.method === 'GET' || this.method === 'HEAD') && body !== null) {
            throw new TypeError('Body not allowed for GET or HEAD requests');
        }

        // A user-supplied ReadableStream body requires duplex: 'half' (spec
        // compliant). A stream inherited from another Request — via clone(), or
        // fetch() re-wrapping a Request argument — is an internal body and
        // carries no such requirement.
        if (options.body instanceof ReadableStream && options.duplex !== 'half') {
            throw new TypeError('ReadableStream body requires duplex: "half" option');
        }

        initBody(this, body);

        if (bodySource) {
            copyBodySize(bodySource, this);
        }

        if (this.method === 'GET' || this.method === 'HEAD') {
            if (options.cache === 'no-store' || options.cache === 'no-cache') {
                // Search for a '_' parameter in the query string
                const reParamSearch = /([?&])_=[^&]*/;

                if (reParamSearch.test(this.url)) {
                    // If it already exists then set the value with the current time
                    this.url = this.url.replace(reParamSearch, '$1_=' + new Date().getTime());
                } else {
                    // Otherwise add a new '_' parameter to the end with the current time
                    const reQueryString = /\?/;

                    this.url += (reQueryString.test(this.url) ? '&' : '?') + '_=' + new Date().getTime();
                }
            }
        }
    }

    clone() {
        const body = cloneBody(this);

        const request = new Request(this, { body, duplex: body ? 'half' : undefined });

        copyBodySize(this, request);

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
