import core from 'tjs:internal/core';
const NativeHttpClient = core.HttpClient;

const kMaxRedirects = 20;

// How long the rest of a response that is not delivered may take, in milliseconds.
const kLeaveDelay = 10;

// https://fetch.spec.whatwg.org/#redirect-status
const kRedirectStatuses = new Set([ 301, 302, 303, 307, 308 ]);

// The Fetch standard names only Authorization, because a web page can't set the
// other two. Callers can here, and they are credentials just the same.
const kCredentialHeaders = new Set([ 'authorization', 'cookie', 'proxy-authorization' ]);

// Describe the body, so they go when a redirect drops it.
const kBodyHeaders = new Set([ 'content-encoding', 'content-language', 'content-location', 'content-type' ]);

// libwebsockets takes any scheme for HTTP, and the path of a URL with another one
// may have spaces in it even when serialized.
function isHttpUrl(url) {
    return /^https?:/.test(url);
}

// In a URL they are percent-encoded.
function basicAuthorization({ username, password }) {
    const decoded = `${username}:${password}`.replace(/%([0-9a-f]{2})/gi,
        (_, hex) => String.fromCharCode(parseInt(hex, 16)));

    return `Basic ${btoa(decoded)}`;
}

// What to send as Authorization if the server asks for it, or null. Headers of the
// caller's own, as [ name, value ], win over the user name and password of the URL.
function urlAuthorization(url, headers) {
    if (headers.some(([ name ]) => name.toLowerCase() === 'authorization')) {
        return null;
    }

    const parsed = new URL(url);

    return parsed.username || parsed.password ? basicAuthorization(parsed) : null;
}

// Whether a WWW-Authenticate header has Basic among its schemes. Basic shows the
// password to the server, so it is not for one that only asks for others.
function asksForBasic(challenge) {
    return /(^|,)\s*basic(\s|,|$)/i.test(challenge);
}

class HttpClient {
    #redirectMode = 'follow';
    #redirectCount = 0;
    #contentLength = -1;
    #method = '';
    #url = '';
    #body = null;
    #headers = [];
    #cookies = false;
    #allowInsecure = false;
    #useUrlCredentials = false;
    #client = null;
    #startTime = 0; // Of the first request, 0 before it
    #leaveTimer = 0; // See #leaveResponse()

    get onstatus() {
        return this._onstatus ?? null;
    }

    set onstatus(v) {
        this._onstatus = v;
    }

    get onurl() {
        return this._onurl ?? null;
    }

    set onurl(v) {
        this._onurl = v;
    }

    get onheader() {
        return this._onheader ?? null;
    }

    set onheader(v) {
        this._onheader = v;
    }

    get onheadersend() {
        return this._onheadersend ?? null;
    }

    set onheadersend(v) {
        this._onheadersend = v;
    }

    get ondata() {
        return this._ondata ?? null;
    }

    set ondata(v) {
        this._ondata = v;
    }

    get oncomplete() {
        return this._oncomplete ?? null;
    }

    set oncomplete(v) {
        this._oncomplete = v;
    }

    get ondrain() {
        return this._ondrain ?? null;
    }

    set ondrain(v) {
        this._ondrain = v;
    }

    get timeout() {
        return this.#client ? this.#client.timeout : 0;
    }

    set timeout(v) {
        if (this.#client) {
            this.#client.timeout = v;
        }

        this._timeout = v;
    }

    get streaming() {
        return this.#client ? this.#client.streaming : false;
    }

    set streaming(v) {
        this._streaming = v;

        if (this.#client) {
            this.#client.streaming = v;
        }
    }

    // The length of a streaming body, if it is known.
    get contentLength() {
        return this.#contentLength;
    }

    set contentLength(v) {
        this.#contentLength = v;
    }

    // Whether a redirect was followed on the way to the response.
    get redirected() {
        return this.#redirectCount > 0;
    }

    get redirectMode() {
        return this.#redirectMode;
    }

    set redirectMode(v) {
        if (v === 'follow' || v === 'error' || v === 'manual') {
            this.#redirectMode = v;
        }
    }

    setRequestHeader(name, value) {
        this.#headers.push([ name, value ]);

        if (this.#client) {
            this.#client.setRequestHeader(name, value);
        }
    }

    setEnableCookies(enable) {
        this.#cookies = !!enable;

        if (this.#client) {
            this.#client.setEnableCookies(enable);
        }
    }

    setAllowInsecure(allow) {
        this.#allowInsecure = !!allow;

        if (this.#client) {
            this.#client.setAllowInsecure(allow);
        }
    }

    // Whether to answer a 401 with the user name and password of the URL, which are
    // ignored otherwise. Not for a request with a streaming body, which can't be sent again.
    // https://fetch.spec.whatwg.org/#concept-request-use-url-credentials-flag
    setUseUrlCredentials(use) {
        this.#useUrlCredentials = !!use;
    }

    sendData(data) {
        // A read from the body stream may finish after a redirect dropped the
        // body. The client is then the next request's, which has none.
        if (this.#client && this._streaming) {
            this.#client.sendData(data);
        }
    }

    abort() {
        if (this.#client) {
            this.#client.abort();
            this.#client = null;
        }
    }

    // Like abort(), but calls nothing back. Pending microtasks run after every call from
    // native code, so abort() runs them before it returns, and this does not.
    cancel() {
        const client = this.#client;

        if (client) {
            this.#client = null;
            core.clearTimeout(this.#leaveTimer);
            client.oncomplete = null;
            client.abort();
        }
    }

    // The URL has to be a serialized one, for which isHttpUrl() is true.
    open(method, url, body) {
        this.#method = method;
        this.#url = url;
        this.#body = body !== undefined ? body : null;
        this.#redirectCount = 0;
        this.#startTime = 0;
        this.#connect();
    }

    // Call next() without the rest of a response that nobody wants, which may never
    // end. Most have a short body, or none, that comes along with the headers: that is
    // worth the wait, because the connection can then be used for the next request.
    #leaveResponse(client, next) {
        const timer = core.setTimeout(() => {
            client.oncomplete = null;
            client.abort();
            next();
        }, kLeaveDelay);

        this.#leaveTimer = timer;
        client.ondata = null;

        client.oncomplete = error => {
            core.clearTimeout(timer);

            if (error === 'ABORTED' || error === 'TIMED_OUT') {
                this._oncomplete?.(error);
            } else {
                next();
            }
        };
    }

    // Fail the request without delivering the response.
    #failResponse(client, error, reason) {
        client.onstatus = null;
        client.onurl = null;
        client.onheader = null;
        client.onheadersend = null;

        this.#leaveResponse(client, () => {
            this._oncomplete?.(error, reason);
        });
    }

    #followRedirect(client, status, location) {
        this.#redirectCount++;

        if (this.#redirectCount > kMaxRedirects) {
            this.#failResponse(client, 'TOO_MANY_REDIRECTS');

            return;
        }

        // The stream is already being read and can't be sent again. The
        // standard makes this an error for POST with 301 and 302 too, although
        // those would drop the body.
        if (this._streaming && status !== 303) {
            this.#failResponse(client, 'REDIRECT_FAILED',
                'a ReadableStream body cannot be sent again after a redirect');

            return;
        }

        this.#leaveResponse(client, () => {
            let target;

            // Resolve relative URLs.
            try {
                target = new URL(location, this.#url);
            } catch {
                this._oncomplete?.('REDIRECT_FAILED');

                return;
            }

            if (!isHttpUrl(target.href)) {
                this._oncomplete?.('REDIRECT_FAILED', `redirected to an unsupported protocol: ${target.protocol}`);

                return;
            }

            const sameOrigin = target.origin === new URL(this.#url).origin;

            // A relative Location takes them over from the URL it is resolved with. The
            // standard lets them pass unless a redirect has led to another origin.
            // fetch() has no such URL to start with, and like Node's refuses them all.
            if ((target.username || target.password) && !(this.#useUrlCredentials && sameOrigin)) {
                this._oncomplete?.('REDIRECT_FAILED', 'redirected to a URL that includes credentials');

                return;
            }

            // Removed for good, not just for this hop: a later redirect back to
            // the original origin must not get it either.
            // https://fetch.spec.whatwg.org/#http-redirect-fetch
            if (!sameOrigin) {
                this.#removeHeaders(kCredentialHeaders);
                this.#useUrlCredentials = false;
            }

            this.#url = target.href;

            const becomesGet = status === 303
                ? this.#method !== 'GET' && this.#method !== 'HEAD'
                : (status === 301 || status === 302) && this.#method === 'POST';

            if (becomesGet) {
                this.#method = 'GET';
                this.#body = null;
                this._streaming = false;
                this.#removeHeaders(kBodyHeaders);
            }

            // Reconnect to the new URL.
            this.#connect();
        });
    }

    #authenticate(client, authorization) {
        this.#leaveResponse(client, () => {
            this.#headers.push([ 'Authorization', authorization ]);
            this.#connect();
        });
    }

    #removeHeaders(names) {
        this.#headers = this.#headers.filter(([ name ]) => !names.has(name.toLowerCase()));
    }

    #connect() {
        const client = new NativeHttpClient();

        // The timeout covers all requests together, so it goes on after a redirect.
        client.startTime = this.#startTime;

        if (this._timeout > 0) {
            client.timeout = this._timeout;
        }

        // A busy program may get to a redirect only after the timeout.
        if (client.overdue) {
            this._oncomplete?.('TIMED_OUT');

            return;
        }

        this.#client = client;

        if (this.#cookies) {
            client.setEnableCookies(true);
        }

        if (this.#allowInsecure) {
            client.setAllowInsecure(true);
        }

        if (this._streaming) {
            client.streaming = true;
            client.contentLength = this.#contentLength;
        }

        // Re-apply stored headers for redirect hops.
        for (const [ name, value ] of this.#headers) {
            client.setRequestHeader(name, value);
        }

        client.onstatus = status => {
            const redirect = this.#redirectMode !== 'manual' && kRedirectStatuses.has(status);
            const authorization = status === 401 && this.#useUrlCredentials
                ? urlAuthorization(this.#url, this.#headers)
                : null;

            if (!redirect && authorization === null) {
                this._onstatus?.(status);

                return;
            }

            if (redirect && this.#redirectMode === 'error') {
                this.#failResponse(client, 'REDIRECT_ERROR');

                return;
            }

            // Without a Location, or a challenge we can answer, the caller gets this
            // response, so hold it back until all the headers are in.
            const headers = [];
            let location = null;
            let challenged = false;
            let responseUrl;

            client.onurl = url => {
                responseUrl = url;
            };

            client.onheader = (name, value) => {
                headers.push([ name, value ]);

                name = name.toLowerCase();

                if (name === 'location') {
                    location = location === null ? value : `${location}, ${value}`;
                } else if (name === 'www-authenticate' && asksForBasic(value)) {
                    challenged = true;
                }
            };

            client.onheadersend = () => {
                if (redirect && location !== null) {
                    this.#followRedirect(client, status, location);

                    return;
                }

                if (authorization !== null && challenged) {
                    this.#authenticate(client, authorization);

                    return;
                }

                this._onstatus?.(status);
                this._onurl?.(responseUrl);

                for (const [ name, value ] of headers) {
                    this._onheader?.(name, value);
                }

                this._onheadersend?.();
            };
        };

        client.onurl = url => {
            this._onurl?.(url);
        };

        client.onheader = (name, value) => {
            this._onheader?.(name, value);
        };

        client.onheadersend = () => {
            this._onheadersend?.();
        };

        client.ondata = chunk => {
            this._ondata?.(chunk);
        };

        client.oncomplete = (error, reason) => {
            this._oncomplete?.(error, reason);
        };

        client.ondrain = () => {
            this._ondrain?.();
        };

        client.open(this.#method, this.#url, this.#body);
        this.#startTime = client.startTime;
    }
}

export { asksForBasic, HttpClient, isHttpUrl, urlAuthorization };
