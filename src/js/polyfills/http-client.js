import core from 'tjs:internal/core';
const NativeHttpClient = core.HttpClient;

const kMaxRedirects = 20;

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
    #client = null;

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

    // The URL has to be a serialized one, for which isHttpUrl() is true.
    open(method, url, body) {
        this.#method = method;
        this.#url = url;
        this.#body = body !== undefined ? body : null;
        this.#redirectCount = 0;
        this.#connect();
    }

    // Fail the request once the response has ended, without delivering it.
    #failResponse(client, error, reason) {
        client.onstatus = null;
        client.onheader = null;
        client.onheadersend = null;
        client.ondata = null;

        client.oncomplete = () => {
            this._oncomplete?.(error, reason);
        };
    }

    // Send the next request once the redirect response has ended.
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

        client.ondata = null;

        client.oncomplete = error => {
            if (error) {
                this._oncomplete?.(error);

                return;
            }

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

            // Removed for good, not just for this hop: a later redirect back to
            // the original origin must not get it either.
            // https://fetch.spec.whatwg.org/#http-redirect-fetch
            if (target.origin !== new URL(this.#url).origin) {
                this.#removeHeaders(kCredentialHeaders);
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
        };
    }

    #removeHeaders(names) {
        this.#headers = this.#headers.filter(([ name ]) => !names.has(name.toLowerCase()));
    }

    #connect() {
        const client = new NativeHttpClient();

        this.#client = client;

        if (this._timeout > 0) {
            client.timeout = this._timeout;
        }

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
            if (this.#redirectMode === 'manual' || !kRedirectStatuses.has(status)) {
                this._onstatus?.(status);

                return;
            }

            if (this.#redirectMode === 'error') {
                this.#failResponse(client, 'REDIRECT_ERROR');

                return;
            }

            // Without a Location the caller gets this response, so hold it back
            // until all the headers are in.
            const headers = [];
            let location = null;
            let responseUrl;

            client.onurl = url => {
                responseUrl = url;
            };

            client.onheader = (name, value) => {
                headers.push([ name, value ]);

                if (name.toLowerCase() === 'location') {
                    location = value;
                }
            };

            client.onheadersend = () => {
                if (location !== null) {
                    this.#followRedirect(client, status, location);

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
    }
}

export { HttpClient, isHttpUrl };
