import { cloneBody, initBody, mixinBody } from './body.js';
import { Headers, copyHeaders } from './headers.js';


const redirectStatuses = [ 301, 302, 303, 307, 308 ];

// https://fetch.spec.whatwg.org/#null-body-status
export const nullBodyStatuses = new Set([ 101, 103, 204, 205, 304 ]);

// Marks a response as reached through a redirect. For fetch(): unlike `url`, this is not
// an option of the constructor.
export let markRedirected;

export class Response {
    #redirected = false;

    static {
        markRedirected = response => {
            response.#redirected = true;
        };
    }

    constructor(bodyInit, options = {}) {
        this.type = 'default';
        // An unsigned short in Web IDL. The checks need the number that is sent.
        this.status = options.status === undefined ? 200 : options.status & 0xffff;

        if (this.status < 200 || this.status > 599) {
            throw new RangeError(`The status provided (${this.status}) is outside the range [200, 599].`);
        }

        this.ok = this.status >= 200 && this.status < 300;
        this.statusText = options.statusText === undefined ? '' : '' + options.statusText;
        this.headers = new Headers(options.headers);
        this.url = options.url || '';

        if (bodyInit !== undefined && bodyInit !== null && nullBodyStatuses.has(this.status)) {
            throw new TypeError(`A response with status ${this.status} cannot have a body`);
        }

        initBody(this, bodyInit);
    }

    static error() {
        const response = new Response(null, { status: 200, statusText: '' });

        response.ok = false;
        response.status = 0;
        response.type = 'error';

        return response;
    }

    static json(data, init = {}) {
        const body = JSON.stringify(data);
        const headers = new Headers(init.headers);

        if (!headers.has('content-type')) {
            headers.set('content-type', 'application/json');
        }

        return new Response(body, {
            ...init,
            headers,
        });
    }

    static redirect(url, status = 302) {
        const location = URL.parse(url);

        if (!location) {
            throw new TypeError(`Failed to parse URL from ${url}`);
        }

        const response = new Response(null, { status, headers: { location: location.href } });

        if (!redirectStatuses.includes(response.status)) {
            throw new RangeError(`The status provided (${status}) is not one of a redirect`);
        }

        return response;
    }

    get redirected() {
        return this.#redirected;
    }

    clone() {
        const response = new Response(cloneBody(this), {
            statusText: this.statusText,
            url: this.url
        });

        response.headers = copyHeaders(this.headers);

        // Response.error() has a status that the constructor refuses.
        response.status = this.status;
        response.ok = this.ok;
        response.type = this.type;
        response.#redirected = this.#redirected;

        return response;
    }
}

mixinBody(Response.prototype);
