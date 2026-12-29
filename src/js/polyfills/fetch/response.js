import core from 'tjs:internal/core';

import { cloneBody, initBody, mixinBody } from './body.js';
import { Headers, copyHeaders } from './headers.js';


const redirectStatuses = [ 301, 302, 303, 307, 308 ];

// https://fetch.spec.whatwg.org/#null-body-status
export const nullBodyStatuses = new Set([ 101, 103, 204, 205, 304 ]);

// Makes a Response of what came from the network or from another one. The constructor
// takes less: no status above 599, for example, although a server may send one.
export let createResponse;

function isOk(status) {
    return status >= 200 && status < 300;
}

export class Response {
    #redirected = false;

    static {
        createResponse = (body, { status, headers, url, redirected }) => {
            const response = new Response(body, { url });

            response.status = status;
            response.ok = isOk(status);
            response.headers = headers;
            response.#redirected = redirected;

            return response;
        };
    }

    constructor(bodyInit, options = {}) {
        core.markUncloneable(this);
        this.type = 'default';
        // An unsigned short in Web IDL. The checks need the number that is sent.
        this.status = options.status === undefined ? 200 : options.status & 0xffff;

        if (this.status < 200 || this.status > 599) {
            throw new RangeError(`The status provided (${this.status}) is outside the range [200, 599].`);
        }

        this.ok = isOk(this.status);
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
        const response = createResponse(cloneBody(this), {
            status: this.status,
            headers: copyHeaders(this.headers),
            url: this.url,
            redirected: this.redirected,
        });

        response.statusText = this.statusText;
        response.type = this.type;

        return response;
    }
}

mixinBody(Response.prototype);
