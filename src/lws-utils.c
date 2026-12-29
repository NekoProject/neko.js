/*
 * txiki.js
 *
 * Copyright (c) 2026-present Saúl Ibarra Corretgé <s@saghul.net>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
 * THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

#include "cacert.h"
#include "mem.h"
#include "private.h"
#include "version.h"

#include <mbedtls/oid.h>
#include <mbedtls/pem.h>
#include <mbedtls/x509_crt.h>
#include <stdio.h>
#include <string.h>

#ifdef _MSC_VER
#define strtok_r strtok_s
#endif

#define TJS__UA_STRING                                                                                                 \
    "neko.js/" STRINGIFY(TJS_VERSION_MAJOR) "." STRINGIFY(TJS_VERSION_MINOR) "." STRINGIFY(TJS_VERSION_PATCH)          \
        TJS_VERSION_SUFFIX

extern const struct lws_protocols tjs_ws_protocol;
extern const struct lws_protocols tjs_http_protocol;

static const char *tjs__lws_url_authority(const char *url) {
    const char *p = strstr(url, "://");

    return p ? p + 3 : url;
}

/* Where the host of url starts: behind the user name and password, which end at the
 * last '@' of the authority. */
static const char *tjs__lws_url_host(const char *url) {
    const char *p = tjs__lws_url_authority(url);
    const char *host = p;

    for (const char *end = p + strcspn(p, "/?"); p < end; p++) {
        if (*p == '@') {
            host = p + 1;
        }
    }

    return host;
}

/* Whether two URLs from tjs__http_url_normalize() are the same up to the path: scheme,
 * user name, password, host and port. */
static bool tjs__lws_url_same_server(const char *a, const char *b) {
    size_t prefix = (size_t) (tjs__lws_url_authority(a) - a);
    size_t len = prefix + strcspn(a + prefix, "/") + 1;

    return !strncmp(a, b, len);
}

/* lws_parse_uri_create() takes everything up to the first ':' for the host, so with
 * a user name in the URL it would name another server than the URL does. Returns
 * NULL on failure; free the result with lws_parse_uri_destroy(). */
lws_parse_uri_t *tjs__lws_parse_url(const char *url) {
    const char *host = tjs__lws_url_host(url);
    size_t prefix = (size_t) (tjs__lws_url_authority(url) - url);

    if (host == url + prefix) {
        return lws_parse_uri_create(url);
    }

    char *clean = tjs__malloc(prefix + strlen(host) + 1);
    CHECK_NOT_NULL(clean);
    memcpy(clean, url, prefix);
    strcpy(clean + prefix, host);

    lws_parse_uri_t *uri = lws_parse_uri_create(clean);
    tjs__free(clean);

    return uri;
}

/* Format the value of the HTTP "Host" header for a client connection into buf.
 * lws emits lws_client_connect_info.host verbatim, so a non-default port must
 * be appended and IPv6 literals bracketed (RFC 7230 §5.4 / RFC 3986 §3.2.2).
 * lws_parse_uri_create() stores IPv6 hosts without their brackets and defaults
 * the port to 80 (http/ws) or 443 (https/wss). */
void tjs__lws_format_host(char *buf, size_t buflen, const char *scheme, const char *host, int port) {
    int default_port = (!strcmp(scheme, "https") || !strcmp(scheme, "wss")) ? 443 : 80;
    bool is_ipv6 = strchr(host, ':') != NULL;
    const char *lb = is_ipv6 ? "[" : "";
    const char *rb = is_ipv6 ? "]" : "";

    if (port == default_port) {
        lws_snprintf(buf, buflen, "%s%s%s", lb, host, rb);
    } else {
        lws_snprintf(buf, buflen, "%s%s%s:%d", lb, host, rb, port);
    }
}

/* The origin-form request path of url, however long, without the fragment, which is
 * not for the server. Free it with tjs__free(). The URL has to be a serialized one. It is derived from the
 * original string because lws_parse_uri_create() strips one leading '/' from
 * the path except when nothing would remain, so its path is ambiguous: "/" can
 * come from "", "/" or "//". The authority ends at the first '/' or '?', the
 * same place lws's host/port scan stops. */
char *tjs__lws_request_path(const char *url) {
    const char *p = tjs__lws_url_authority(url);
    p += strcspn(p, "/?");

    size_t len = strcspn(p, "#");
    char *path = tjs__malloc(len + 2);
    CHECK_NOT_NULL(path);

    char *dest = path;
    if (*p != '/') {
        *dest++ = '/';
    }
    memcpy(dest, p, len);
    dest[len] = '\0';

    return path;
}

#define TJS_LWS_HTTP_LOAD_PROTOCOL_NAME "tjs-http-load"

typedef struct {
    TBuf *dbuf;
    int status;
    bool done;
    bool connect_failed;
    char *location; /* where a redirect goes to, or NULL */
} TJSHttpLoadCtx;

/* The Location of a redirect, or NULL. Free it with tjs__free(). */
static char *tjs__lws_redirect_location(struct lws *wsi, int status) {
    if (status != 301 && status != 302 && status != 303 && status != 307 && status != 308) {
        return NULL;
    }

    /* RFC 9110 10.2.2: with two, we can't know which was meant. */
    char c;
    if (lws_hdr_copy_fragment(wsi, &c, 1, WSI_TOKEN_HTTP_LOCATION, 1) != -1) {
        return NULL;
    }

    int len = lws_hdr_total_length(wsi, WSI_TOKEN_HTTP_LOCATION);
    if (len <= 0) {
        return NULL;
    }

    char *location = tjs__malloc(len + 1);
    CHECK_NOT_NULL(location);
    CHECK_EQ(lws_hdr_copy(wsi, location, len + 1, WSI_TOKEN_HTTP_LOCATION), len);

    return location;
}

static int tjs_lws_http_load_callback(struct lws *wsi,
                                      enum lws_callback_reasons reason,
                                      void *user,
                                      void *in,
                                      size_t len) {
    TJSHttpLoadCtx *ctx = (TJSHttpLoadCtx *) user;

    if (!ctx) {
        return 0;
    }

    switch (reason) {
        case LWS_CALLBACK_ESTABLISHED_CLIENT_HTTP:
            ctx->status = (int) lws_http_client_http_response(wsi);
            ctx->location = tjs__lws_redirect_location(wsi, ctx->status);
            if (ctx->location) {
                ctx->done = true; /* without waiting for the body */
            }
            break;

        case LWS_CALLBACK_RECEIVE_CLIENT_HTTP: {
            char buffer[4096 + LWS_PRE];
            char *px = buffer + LWS_PRE;
            int lenx = sizeof(buffer) - LWS_PRE;

            if (lws_http_client_read(wsi, &px, &lenx) < 0) {
                return -1;
            }
            break;
        }

        case LWS_CALLBACK_RECEIVE_CLIENT_HTTP_READ:
            if (tbuf_put(ctx->dbuf, (const uint8_t *) in, len)) {
                return -1;
            }
            break;

        case LWS_CALLBACK_COMPLETED_CLIENT_HTTP:
            ctx->done = true;
            break;

        case LWS_CALLBACK_CLOSED_CLIENT_HTTP:
            if (!ctx->done) {
                ctx->status = -1;
                ctx->done = true;
            }
            break;

        case LWS_CALLBACK_CLIENT_CONNECTION_ERROR:
            ctx->status = -1;
            ctx->done = true;
            ctx->connect_failed = true;
            break;

        case LWS_CALLBACK_TIMER:
            ctx->status = -2;
            ctx->done = true;
            return -1;

        case LWS_CALLBACK_CLIENT_APPEND_HANDSHAKE_HEADER: {
            unsigned char **p = (unsigned char **) in, *end = (*p) + len;

            if (lws_add_http_header_by_name(wsi,
                                            (const unsigned char *) "user-agent:",
                                            (const unsigned char *) TJS__UA_STRING,
                                            (int) strlen(TJS__UA_STRING),
                                            p,
                                            end)) {
                return -1;
            }
            break;
        }

        default:
            break;
    }

    return 0;
}

static const struct lws_protocols tjs_http_load_protocol = {
    .name = TJS_LWS_HTTP_LOAD_PROTOCOL_NAME,
    .callback = tjs_lws_http_load_callback,
    .per_session_data_size = 0,
    .rx_buffer_size = 0,
};

static void tjs__lws_keepalive_cb(uv_async_t *handle) {
    /* No-op; the handle just keeps the loop alive when referenced. */
    (void) handle;
}

static void *tjs__lws_realloc(void *ptr, size_t size, const char *reason) {
    (void) reason;
    if (size == 0) {
        tjs__free(ptr);
        return NULL;
    }
    if (ptr == NULL) {
        return tjs__malloc(size);
    }
    return tjs__realloc(ptr, size);
}

void tjs__lws_setup(void) {
    /* Must run before any lws call that allocates (e.g. lws_parse_uri_create)
     * so every lws allocation is paired with the same allocator. Setting it
     * later would free early allocations with the wrong free function. */
    lws_set_allocator(tjs__lws_realloc);
    lws_set_log_level(0, NULL);
}

/* Called at runtime creation rather than from tjs__lws_init: module loading
 * over http (tjs__lws_load_http) creates a one-shot lws context that may come
 * before the runtime's main lws context exists. Mirrors lws's global log
 * context after lws_set_log_level(0, NULL) above, so logs stay off. */
void tjs__lws_init_log_cx(TJSRuntime *qrt) {
    memset(&qrt->lws.log_cx, 0, sizeof(qrt->lws.log_cx));
    qrt->lws.log_cx.u.emit = lwsl_emit_stderr;
    qrt->lws.log_cx.lll_flags = 0;
}

#define TJS__PEM_CERT_BEGIN "-----BEGIN CERTIFICATE-----"
#define TJS__PEM_CERT_END   "-----END CERTIFICATE-----"

/* Returns 0, or a libuv error if the file can't be read. *ret is what
 * mbedtls_x509_crt_parse() returned.
 *
 * That function counts the PEM blocks that failed only when it gets to the end
 * of the buffer: a block holding nothing but line breaks stops it with an error
 * code, keeping the certificates before it in the chain and never reading those
 * after it. So *skipped is the number of PEM headers less what the chain holds. */
static int tjs__load_certs(JSContext *ctx,
                           const char *path,
                           mbedtls_x509_crt *chain,
                           int *ret,
                           int *parsed,
                           int *skipped) {
    TBuf dbuf;
    tbuf_init(ctx, &dbuf);

    int r = tjs__load_file(ctx, &dbuf, path);
    if (r != 0) {
        tbuf_free(&dbuf);
        return r;
    }

    /* mbedtls only recognizes PEM when the length includes a trailing NUL. */
    CHECK_EQ(tbuf_putc(&dbuf, 0), 0);
    *ret = mbedtls_x509_crt_parse(chain, dbuf.buf, dbuf.size);

    *parsed = 0;
    for (const mbedtls_x509_crt *c = chain; c; c = c->next) {
        if (c->raw.len > 0) {
            (*parsed)++;
        }
    }

    int blocks = 0;
    for (const char *p = strstr((const char *) dbuf.buf, TJS__PEM_CERT_BEGIN); p;
         p = strstr(p + 1, TJS__PEM_CERT_BEGIN)) {
        blocks++;
    }
    *skipped = blocks > *parsed ? blocks - *parsed : 0;

    tbuf_free(&dbuf);

    return 0;
}

static void tjs__put_certs(TBuf *pem, const mbedtls_x509_crt *chain) {
    static const char begin[] = TJS__PEM_CERT_BEGIN "\n";
    static const char end[] = TJS__PEM_CERT_END "\n";

    for (const mbedtls_x509_crt *c = chain; c; c = c->next) {
        if (c->raw.len == 0) {
            continue;
        }

        size_t len = 0;
        mbedtls_pem_write_buffer(begin, end, c->raw.p, c->raw.len, NULL, 0, &len);
        CHECK_EQ(tbuf_claim(pem, len), 0);
        CHECK_EQ(mbedtls_pem_write_buffer(begin, end, c->raw.p, c->raw.len, pem->buf + pem->size, len, &len), 0);
        pem->size += len - 1; /* len counts the NUL */
    }
}

/* lws gives up on a vhost's client TLS when a single certificate in its CA data
 * fails to parse, and then every HTTPS request fails. A bundle like that is
 * ignored: the embedded one at least keeps public servers reachable. */
static bool tjs__put_ca_bundle(TJSRuntime *qrt, TBuf *pem) {
    const char *path = qrt->lws.ca_bundle_path;
    char reason[64] = "";
    int ret, parsed, skipped;
    mbedtls_x509_crt chain;
    mbedtls_x509_crt_init(&chain);

    int r = tjs__load_certs(qrt->ctx, path, &chain, &ret, &parsed, &skipped);
    if (r != 0) {
        snprintf(reason, sizeof(reason), "%s", uv_strerror(r));
    } else if (parsed == 0) {
        snprintf(reason, sizeof(reason), "no certificate in it could be parsed");
    } else if (ret != 0) {
        snprintf(reason, sizeof(reason), "%d certificate(s) failed to parse", skipped);
    }

    bool ok = reason[0] == '\0';
    if (ok) {
        tjs__put_certs(pem, &chain);
    } else {
        fprintf(stderr, "warning: ignoring CA bundle (%s): %s\n", path, reason);
    }

    mbedtls_x509_crt_free(&chain);

    return ok;
}

static void tjs__put_extra_ca_certs(TJSRuntime *qrt, TBuf *pem, const char *name, const char *path) {
    int ret, parsed, skipped;
    mbedtls_x509_crt chain;
    mbedtls_x509_crt_init(&chain);

    int r = tjs__load_certs(qrt->ctx, path, &chain, &ret, &parsed, &skipped);
    if (r != 0) {
        fprintf(stderr, "warning: ignoring %s (%s): %s\n", name, path, uv_strerror(r));
    } else if (parsed == 0) {
        fprintf(stderr, "warning: ignoring %s (%s): no certificate in it could be parsed\n", name, path);
    } else {
        if (skipped > 0) {
            fprintf(stderr, "warning: %s (%s): skipped %d certificate(s) that failed to parse\n", name, path, skipped);
        }
        tjs__put_certs(pem, &chain);
    }

    mbedtls_x509_crt_free(&chain);
}

/* The CAs installed in the system, for all runtimes. Only read once it is loaded. */
static mbedtls_x509_crt tjs__system_ca_certs;
static uv_once_t tjs__system_ca_once = UV_ONCE_INIT;

/* mbedtls doesn't support the extensions that get here. Reporting that only fails the certificate
 * if the extension is critical, so name constraints, which mbedtls would ignore, are noted. */
static int tjs__on_cert_extension(void *opaque,
                                  const mbedtls_x509_crt *crt,
                                  const mbedtls_x509_buf *oid,
                                  int critical,
                                  const unsigned char *p,
                                  const unsigned char *end) {
    bool *has_name_constraints = opaque;

    if (MBEDTLS_OID_CMP(MBEDTLS_OID_NAME_CONSTRAINTS, oid) == 0) {
        *has_name_constraints = true;
    }

    return MBEDTLS_ERR_X509_FEATURE_UNAVAILABLE;
}

static bool tjs__is_same_buf(const mbedtls_x509_buf *a, const mbedtls_x509_buf *b) {
    return a->len == b->len && memcmp(a->p, b->p, a->len) == 0;
}

/* mbedtls trusts every CA in its list, also an intermediate one whose root is not trusted. */
static bool tjs__can_use_system_ca(const uint8_t *der, size_t len, bool any_issuer) {
    bool has_name_constraints = false;
    mbedtls_x509_crt cert;
    mbedtls_x509_crt_init(&cert);

    bool ok =
        mbedtls_x509_crt_parse_der_with_ext_cb(&cert, der, len, 1, tjs__on_cert_extension, &has_name_constraints) ==
            0 &&
        !has_name_constraints && (any_issuer || tjs__is_same_buf(&cert.issuer_raw, &cert.subject_raw));

    for (const mbedtls_x509_crt *c = &tjs__system_ca_certs; ok && c; c = c->next) {
        ok = !tjs__is_same_buf(&c->raw, &cert.raw);
    }

    mbedtls_x509_crt_free(&cert);

    return ok;
}

static void tjs__add_system_ca(void *opaque, const uint8_t *der, size_t len, bool any_issuer) {
    if (tjs__can_use_system_ca(der, len, any_issuer)) {
        CHECK_EQ(mbedtls_x509_crt_parse_der(&tjs__system_ca_certs, der, len), 0);
    }
}

static void tjs__load_system_ca_certs(void) {
    mbedtls_x509_crt_init(&tjs__system_ca_certs);
    tjs__system_ca_each(tjs__add_system_ca, NULL);
}

static const mbedtls_x509_crt *tjs__get_system_ca_certs(void) {
    uv_once(&tjs__system_ca_once, tjs__load_system_ca_certs);

    return tjs__system_ca_certs.raw.len > 0 ? &tjs__system_ca_certs : NULL;
}

static void tjs__load_ca_certs(TJSRuntime *qrt) {
    if (qrt->lws.ca_certs_loaded) {
        return;
    }
    qrt->lws.ca_certs_loaded = true;

    TBuf pem;
    tbuf_init(qrt->ctx, &pem);

    bool has_bundle = qrt->lws.ca_bundle_path && tjs__put_ca_bundle(qrt, &pem);
    const mbedtls_x509_crt *system_ca_certs = !has_bundle && qrt->lws.use_system_ca ? tjs__get_system_ca_certs() : NULL;

    if (!has_bundle && !system_ca_certs && !qrt->lws.extra_ca_certs) {
        tbuf_free(&pem);
        return; /* the embedded bundle alone, which needs no copy */
    }

    if (!has_bundle) {
        CHECK_EQ(tbuf_put(&pem, tjs_cacert_pem, tjs_cacert_pem_len), 0);
    }
    tjs__put_certs(&pem, system_ca_certs);

    for (char **p = qrt->lws.extra_ca_certs; p && *p; p += 2) {
        tjs__put_extra_ca_certs(qrt, &pem, p[0], p[1]);
    }

    CHECK_EQ(tbuf_putc(&pem, 0), 0);
    qrt->lws.ca_certs_data = pem.buf;
    qrt->lws.ca_certs_len = (unsigned int) pem.size - 1;
}

const void *tjs__get_ca_certs(TJSRuntime *qrt, unsigned int *len) {
    tjs__load_ca_certs(qrt);

    /* mbedtls_x509_crt_parse() only treats the buffer as PEM when the length
     * includes the trailing NUL (otherwise it parses as DER and fails with
     * -0x2180). Both buffers here are NUL-terminated, so return len + 1. */
    if (qrt->lws.ca_certs_data) {
        *len = qrt->lws.ca_certs_len + 1;
        return qrt->lws.ca_certs_data;
    }

    *len = (unsigned int) tjs_cacert_pem_len + 1;
    return tjs_cacert_pem;
}

static void tjs__set_ca_info(TJSRuntime *qrt, struct lws_context_creation_info *info) {
    info->client_ssl_ca_mem = tjs__get_ca_certs(qrt, &info->client_ssl_ca_mem_len);
}

/*
 * Per-scheme proxy configuration.
 *
 * We parse the proxy env vars ourselves and pass the host and port to lws as
 * separate fields (http_proxy_address + http_proxy_port) via
 * lws_context_creation_info, rather than letting lws read the env var itself.
 * Two lws limitations make this necessary:
 *
 *   1. lws_set_proxy() does not truncate the address at the ':' before the
 *      port (the historical "*p = '\0'" was dropped upstream), so handing it a
 *      "host:port" string leaves the ":port" suffix in http_proxy_address,
 *      which is then used verbatim as the DNS peer address and breaks
 *      resolution.  Passing the port separately keeps the address clean.
 *
 *   2. lws_parse_uri_create() does not understand userinfo, see
 *      tjs__lws_parse_url(). We split any "userinfo@" prefix off ourselves and
 *      hand it back to lws_set_proxy() (which base64-encodes it for the
 *      Proxy-Authorization header) as part of http_proxy_address.
 *
 * Setting http_proxy_address in the info struct also makes lws skip its own
 * getenv("http_proxy") code path.
 */
typedef struct {
    char auth_address[512]; /* "userinfo@host" or "host", never a port (for lws_set_proxy / lws_set_socks) */
    char hostname[256];     /* just host, no userinfo/port (for no_proxy matching) */
    unsigned int port;
    bool is_socks5; /* proxy URL used a socks5/socks5h/socks scheme */
} TJSProxyConfig;

static bool tjs__try_proxy_env(const char *name, char *buf, size_t bufsize) {
    size_t size = bufsize;

    return uv_os_getenv(name, buf, &size) == 0 && size > 0;
}

static bool tjs__parse_proxy_url(const char *env_name1, const char *env_name2, TJSProxyConfig *out) {
    memset(out, 0, sizeof(*out));

    char buf[512];

    if (!tjs__try_proxy_env(env_name1, buf, sizeof(buf)) &&
        (!env_name2 || !tjs__try_proxy_env(env_name2, buf, sizeof(buf)))) {
        return false;
    }

    const char *authority = tjs__lws_url_authority(buf);
    const char *host = tjs__lws_url_host(buf);
    char userinfo[256] = { 0 };

    if (host > authority) {
        size_t size = (size_t) (host - authority); /* with room for the NUL instead of the '@' */
        lws_strncpy(userinfo, authority, size < sizeof(userinfo) ? size : sizeof(userinfo));
    }

    lws_parse_uri_t *uri = tjs__lws_parse_url(buf);
    if (!uri) {
        return false;
    }

    /* Detect SOCKS5 scheme (socks5, socks5h, or bare socks). */
    out->is_socks5 = !strcmp(uri->scheme, "socks5") || !strcmp(uri->scheme, "socks5h") || !strcmp(uri->scheme, "socks");

    /* hostname (no userinfo, no port) is used for no_proxy matching. */
    lws_strncpy(out->hostname, uri->host, sizeof(out->hostname));
    out->port = uri->port;

    /*
     * auth_address is handed to lws_set_proxy() via http_proxy_address: the
     * host plus any userinfo (for Proxy-Authorization), but never the port.
     */
    if (userinfo[0]) {
        lws_snprintf(out->auth_address, sizeof(out->auth_address), "%s@%s", userinfo, uri->host);
    } else {
        lws_strncpy(out->auth_address, uri->host, sizeof(out->auth_address));
    }

    lws_parse_uri_destroy(&uri);

    return out->port > 0 && out->hostname[0];
}

static void tjs__parse_no_proxy(TJSRuntime *qrt) {
    char buf[2048];

    if (!tjs__try_proxy_env("no_proxy", buf, sizeof(buf)) && !tjs__try_proxy_env("NO_PROXY", buf, sizeof(buf))) {
        return;
    }

    /* Count entries (comma-separated). */
    int count = 1;
    for (const char *p = buf; *p; p++) {
        if (*p == ',') {
            count++;
        }
    }

    qrt->lws.no_proxy_entries = js_mallocz(qrt->ctx, count * sizeof(char *));
    if (!qrt->lws.no_proxy_entries) {
        return;
    }

    int idx = 0;
    char *saveptr = NULL;
    char *token = strtok_r(buf, ",", &saveptr);

    while (token && idx < count) {
        /* Trim leading whitespace. */
        while (*token == ' ') {
            token++;
        }

        /* Trim trailing whitespace. */
        size_t len = strlen(token);
        while (len > 0 && token[len - 1] == ' ') {
            len--;
        }

        if (len == 0) {
            token = strtok_r(NULL, ",", &saveptr);
            continue;
        }

        if (len == 1 && token[0] == '*') {
            qrt->lws.no_proxy_wildcard = true;
            token = strtok_r(NULL, ",", &saveptr);
            continue;
        }

        qrt->lws.no_proxy_entries[idx] = js_strndup(qrt->ctx, token, len);
        idx++;
        token = strtok_r(NULL, ",", &saveptr);
    }

    qrt->lws.no_proxy_count = idx;
}

static bool tjs__proxy_configs_equal(const TJSProxyConfig *a, const TJSProxyConfig *b) {
    return a->port == b->port && a->is_socks5 == b->is_socks5 && !strcmp(a->auth_address, b->auth_address);
}

static struct lws_vhost *tjs__create_client_vhost(TJSRuntime *qrt, const char *name, const TJSProxyConfig *proxy) {
    const struct lws_protocols protocols[] = {
        tjs_http_protocol,
        tjs_ws_protocol,
        LWS_PROTOCOL_LIST_TERM,
    };

    struct lws_context_creation_info vinfo;
    memset(&vinfo, 0, sizeof(vinfo));

    vinfo.port = CONTEXT_PORT_NO_LISTEN;
    vinfo.protocols = protocols;
    /*
     * H2_JUST_FIX_WINDOW_UPDATE_OVERFLOW: some h2 servers (e.g. Cloudflare)
     * send a connection-level WINDOW_UPDATE that pushes the tx-credit window
     * to exactly 2^31, one over the spec max; without this lws treats it as a
     * fatal flow-control error and drops the connection. The option makes lws
     * clamp the window instead. lws's own minimal-http-client sets it too.
     */
    vinfo.options = LWS_SERVER_OPTION_DO_SSL_GLOBAL_INIT | LWS_SERVER_OPTION_H2_JUST_FIX_WINDOW_UPDATE_OVERFLOW;
    vinfo.vhost_name = name;
    vinfo.log_cx = &qrt->lws.log_cx;
    /*
     * ALPN list offered on TLS-over-TCP client handshakes.  lws derives its
     * default from the enabled roles, which on an HTTP/3-capable build means
     * "h2,h3,h3,wt,http/1.1" — it offers h3 (and WebTransport) over TCP, where
     * neither can exist.  Most servers ignore the bogus entries, but Fastly
     * selects h3, and lws then takes its QUIC-negotiated-h3 path on a TCP
     * socket: the connection migrates to a new wsi, the request is left queued
     * on the txn queue, and fetch() never settles.  The h3 path sets ALPN "h3"
     * per connection (httpclient.c), which overrides this.
     */
    vinfo.alpn = "h2,http/1.1";
    vinfo.pt_serv_buf_size = 16384;
    vinfo.max_http_header_data2 = 16384;
    /* As many HTTP/1.1 connections to a server as there are requests at once,
     * like Node: none waits behind a response that may never end. */
    vinfo.client_h1_parallel = 1;
    /* Like Node: a server that does not answer is given up after 10 seconds, or
     * if it does, but not to the TLS handshake. */
    vinfo.connect_timeout_secs = 10;
    vinfo.connect_timeout_tls = 1;
    /* Also like Node: an HTTP proxy only answers when it has connected to the
     * server, which may take it long. */
    vinfo.http_proxy_timeout_secs = 300;
    /* fetch takes any method that is a token. Without this lws knows only eight,
     * and "RAW" and some others have a meaning of their own to it. */
    vinfo.client_any_http_method = 1;

    tjs__set_ca_info(qrt, &vinfo);

    /*
     * Configure exactly one proxy kind per vhost and pin the other to ""
     * so lws does not silently fall back to its own getenv() of http_proxy /
     * socks_proxy (lws reads those when the corresponding info field is NULL).
     */
    if (proxy && proxy->is_socks5) {
        vinfo.socks_proxy_address = proxy->auth_address;
        vinfo.socks_proxy_port = proxy->port;
        vinfo.http_proxy_address = "";
        vinfo.http_proxy_port = 0;
    } else if (proxy) {
        vinfo.http_proxy_address = proxy->auth_address;
        vinfo.http_proxy_port = proxy->port;
        vinfo.socks_proxy_address = "";
    } else {
        /* Force no proxy: empty addresses make lws_set_proxy / lws_set_socks
         * fail silently and the vhost talks directly. */
        vinfo.http_proxy_address = "";
        vinfo.http_proxy_port = 0;
        vinfo.socks_proxy_address = "";
    }

    return lws_create_vhost(qrt->lws.ctx, &vinfo);
}

static void tjs__lws_init(TJSRuntime *qrt) {
    struct lws_context_creation_info info;
    memset(&info, 0, sizeof(info));

    info.port = CONTEXT_PORT_NO_LISTEN;
    info.options = LWS_SERVER_OPTION_DO_SSL_GLOBAL_INIT | LWS_SERVER_OPTION_EXPLICIT_VHOSTS;
    /* Match Node.js / Deno default max header size (16 KiB). */
    info.pt_serv_buf_size = 16384;
    info.max_http_header_data2 = 16384;
    /* A client may have 24 requests at once on an HTTP/2 connection and 400 on an HTTP/3 one, but of
     * uploads that come together lws would only take 8, and refuse the others. */
    info.max_http_header_pool_per_mux = 400;

    /* Use the existing libuv event loop via our own event lib. */
    info.event_lib_custom = &tjs_lws_evlib;
    void *foreign_loops[1] = { &qrt->loop };
    info.foreign_loops = foreign_loops;

    /* Cookie jar is context-level in lws, must be set here. Without a path, the cookies
     * are kept in memory: in programs made with `neko compile` and for embedders. */
    info.http_nsc_filepath = qrt->lws.cookie_jar_path;
    info.http_nsc_in_memory = qrt->lws.cookie_jar_path == NULL;
    info.log_cx = &qrt->lws.log_cx;

    qrt->lws.ctx = lws_create_context(&info);
    if (!qrt->lws.ctx) {
        return;
    }

    /* Parse per-scheme proxy settings. */
    TJSProxyConfig http_proxy, https_proxy;
    bool have_http = tjs__parse_proxy_url("http_proxy", "HTTP_PROXY", &http_proxy);
    bool have_https = tjs__parse_proxy_url("https_proxy", "HTTPS_PROXY", &https_proxy);

    /* Fall back to all_proxy / ALL_PROXY. */
    if (!have_http) {
        have_http = tjs__parse_proxy_url("all_proxy", "ALL_PROXY", &http_proxy);
    }

    if (!have_https) {
        have_https = tjs__parse_proxy_url("all_proxy", "ALL_PROXY", &https_proxy);
    }

    /* Parse no_proxy. */
    tjs__parse_no_proxy(qrt);

    /* Create client vhosts. */
    qrt->lws.vh_direct = tjs__create_client_vhost(qrt, "tjs-direct", NULL);

    if (have_http) {
        qrt->lws.vh_http_proxy = tjs__create_client_vhost(qrt, "tjs-http-proxy", &http_proxy);
    }

    if (have_https) {
        /* Reuse the http-proxy vhost if configs are identical. */
        if (have_http && tjs__proxy_configs_equal(&http_proxy, &https_proxy)) {
            qrt->lws.vh_https_proxy = qrt->lws.vh_http_proxy;
        } else {
            qrt->lws.vh_https_proxy = tjs__create_client_vhost(qrt, "tjs-https-proxy", &https_proxy);
        }
    }

    /* Otherwise lws waits with this until the loop runs, and says nothing of the end
     * of a vhost that is gone by then: one of two servers with the same port, closed
     * in the turn that started it. From here on it is done as a vhost is created. */
    lws_protocol_init(qrt->lws.ctx);
}

void tjs__lws_keepalive_init(TJSRuntime *qrt) {
    /* Stays unrefed when idle so the loop can exit, gets refed while client
     * connections are in flight to prevent the loop from exiting during async
     * DNS resolution, and while a server closes: lws does that from timers, which
     * are unrefed too. Owned by the runtime, which closes it at teardown, rather
     * than by the lazily created lws context. */
    CHECK_EQ(uv_async_init(&qrt->loop, &qrt->lws.keepalive, tjs__lws_keepalive_cb), 0);
    uv_unref((uv_handle_t *) &qrt->lws.keepalive);
    qrt->lws.active_conns = 0;
}

void tjs__lws_conn_ref(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);
    if (qrt->lws.active_conns++ == 0) {
        uv_ref((uv_handle_t *) &qrt->lws.keepalive);
    }
}

void tjs__lws_conn_unref(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);
    if (--qrt->lws.active_conns == 0) {
        uv_unref((uv_handle_t *) &qrt->lws.keepalive);
    }
}

struct lws_context *tjs__lws_get_context(JSContext *ctx) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    if (!qrt->lws.ctx) {
        tjs__lws_init(qrt);
    }

    return qrt->lws.ctx;
}

/* "::1", "[::1]" or "[::1]:8080". Without brackets there is no port: "::1:8080" is an
 * address of its own. */
static bool tjs__parse_no_proxy_ipv6(const char *entry, struct in6_addr *addr, int *port) {
    *port = 0;

    if (entry[0] != '[') {
        return uv_inet_pton(AF_INET6, entry, addr) == 0;
    }

    const char *end = strchr(entry, ']');
    char ip[INET6_ADDRSTRLEN];

    if (!end || (size_t) (end - entry) > sizeof(ip)) {
        return false;
    }

    lws_strncpy(ip, entry + 1, (size_t) (end - entry));

    if (end[1] == ':') {
        *port = atoi(end + 2);
    } else if (end[1]) {
        return false;
    }

    return uv_inet_pton(AF_INET6, ip, addr) == 0;
}

/* hostname comes from tjs__lws_parse_url(): an IPv6 address has no brackets. */
static bool tjs__hostname_matches_no_proxy(const char *hostname, int port, const char *entry) {
    struct in6_addr addr;

    if (uv_inet_pton(AF_INET6, hostname, &addr) == 0) {
        struct in6_addr entry_addr;
        int entry_port;

        /* As bytes, because an address can be written in several ways. */
        return tjs__parse_no_proxy_ipv6(entry, &entry_addr, &entry_port) && (entry_port <= 0 || entry_port == port) &&
               !memcmp(&addr, &entry_addr, sizeof(addr));
    }

    /* Check for port-specific entry: "host:port". */
    const char *colon = strrchr(entry, ':');
    int entry_port = 0;
    size_t entry_host_len;

    if (colon && colon != entry) {
        entry_port = atoi(colon + 1);
        entry_host_len = (size_t) (colon - entry);
    } else {
        entry_host_len = strlen(entry);
    }

    /* If the entry specifies a port, it must match. */
    if (entry_port > 0 && entry_port != port) {
        return false;
    }

    size_t hlen = strlen(hostname);

    if (entry[0] == '.') {
        /* Suffix match: ".example.com" matches "foo.example.com" and "example.com". */
        if (hlen >= entry_host_len && !strncasecmp(hostname + hlen - entry_host_len, entry, entry_host_len)) {
            return true;
        }

        /* Also match bare domain: ".example.com" matches "example.com". */
        if (hlen == entry_host_len - 1 && !strncasecmp(hostname, entry + 1, hlen)) {
            return true;
        }

        return false;
    }

    /* Exact case-insensitive match on the hostname part. */
    return hlen == entry_host_len && !strncasecmp(hostname, entry, entry_host_len);
}

struct lws_vhost *tjs__lws_select_vhost(JSContext *ctx, const char *scheme, const char *hostname, int port) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    CHECK_NOT_NULL(qrt);

    /* Check no_proxy list. */
    if (qrt->lws.no_proxy_wildcard) {
        return qrt->lws.vh_direct;
    }

    for (int i = 0; i < qrt->lws.no_proxy_count; i++) {
        if (tjs__hostname_matches_no_proxy(hostname, port, qrt->lws.no_proxy_entries[i])) {
            return qrt->lws.vh_direct;
        }
    }

    /* Select proxy vhost based on scheme. */
    if (!strcmp(scheme, "http") || !strcmp(scheme, "ws")) {
        return qrt->lws.vh_http_proxy ? qrt->lws.vh_http_proxy : qrt->lws.vh_direct;
    }

    if (!strcmp(scheme, "https") || !strcmp(scheme, "wss")) {
        return qrt->lws.vh_https_proxy ? qrt->lws.vh_https_proxy : qrt->lws.vh_direct;
    }

    return qrt->lws.vh_direct;
}

static int tjs__lws_load_http_once(TJSRuntime *qrt, TJSHttpLoadCtx *load_ctx, const char *url) {
    load_ctx->status = -1;
    load_ctx->location = NULL;

    /* Parse URL. */
    lws_parse_uri_t *uri = tjs__lws_parse_url(url);
    if (!uri) {
        return -1;
    }

    bool use_ssl = !strcmp(uri->scheme, "https");

    /* Resolve DNS synchronously.  The lws async DNS resolver is
     * unreliable in a temporary poll-based context. */
    struct addrinfo hints;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;

    uv_getaddrinfo_t dns_req;
    if (uv_getaddrinfo(&qrt->loop, &dns_req, NULL, uri->host, NULL, &hints)) {
        lws_parse_uri_destroy(&uri);
        return -1;
    }

    const struct lws_protocols protocols[] = {
        tjs_http_load_protocol,
        LWS_PROTOCOL_LIST_TERM,
    };

    struct lws_context_creation_info info;
    memset(&info, 0, sizeof(info));

    info.port = CONTEXT_PORT_NO_LISTEN;
    info.protocols = protocols;
    /* See tjs__create_client_vhost: tolerate h2 servers that overflow the
     * connection-level window (e.g. Cloudflare) instead of dropping them. */
    info.options = LWS_SERVER_OPTION_DO_SSL_GLOBAL_INIT | LWS_SERVER_OPTION_H2_JUST_FIX_WINDOW_UPDATE_OVERFLOW;
    info.log_cx = &qrt->lws.log_cx;

    tjs__set_ca_info(qrt, &info);

    /* Parse per-scheme proxy for this one-shot context. */
    TJSProxyConfig proxy_cfg;
    bool have_proxy = false;

    if (use_ssl) {
        have_proxy = tjs__parse_proxy_url("https_proxy", "HTTPS_PROXY", &proxy_cfg);
    } else {
        have_proxy = tjs__parse_proxy_url("http_proxy", "HTTP_PROXY", &proxy_cfg);
    }

    if (!have_proxy) {
        have_proxy = tjs__parse_proxy_url("all_proxy", "ALL_PROXY", &proxy_cfg);
    }

    /* Check no_proxy. */
    if (have_proxy) {
        char no_proxy_buf[2048];
        if (tjs__try_proxy_env("no_proxy", no_proxy_buf, sizeof(no_proxy_buf)) ||
            tjs__try_proxy_env("NO_PROXY", no_proxy_buf, sizeof(no_proxy_buf))) {
            char *saveptr = NULL;
            char *token = strtok_r(no_proxy_buf, ",", &saveptr);

            while (token) {
                while (*token == ' ') {
                    token++;
                }

                size_t tlen = strlen(token);
                while (tlen > 0 && token[tlen - 1] == ' ') {
                    tlen--;
                }

                if (tlen == 1 && token[0] == '*') {
                    have_proxy = false;
                    break;
                }

                char entry[256];
                if (tlen < sizeof(entry)) {
                    memcpy(entry, token, tlen);
                    entry[tlen] = '\0';
                    if (tjs__hostname_matches_no_proxy(uri->host, uri->port, entry)) {
                        have_proxy = false;
                        break;
                    }
                }

                token = strtok_r(NULL, ",", &saveptr);
            }
        }
    }

    if (have_proxy && proxy_cfg.is_socks5) {
        info.socks_proxy_address = proxy_cfg.auth_address;
        info.socks_proxy_port = proxy_cfg.port;
        info.http_proxy_address = "";
    } else if (have_proxy) {
        info.http_proxy_address = proxy_cfg.auth_address;
        info.http_proxy_port = proxy_cfg.port;
        info.socks_proxy_address = "";
    } else {
        /* No proxy: pin both so lws does not read http_proxy/socks_proxy env. */
        info.http_proxy_address = "";
        info.socks_proxy_address = "";
    }

    struct lws_context *lws_ctx = lws_create_context(&info);
    if (!lws_ctx) {
        uv_freeaddrinfo(dns_req.addrinfo);
        lws_parse_uri_destroy(&uri);
        return -1;
    }

    char *full_path = tjs__lws_request_path(url);

    struct lws_client_connect_info cci;
    memset(&cci, 0, sizeof(cci));

    /* lws emits cci.host verbatim as the Host header; include a non-default
     * port so the server sees the correct authority (RFC 7230 §5.4). */
    char host_hdr[512];
    tjs__lws_format_host(host_hdr, sizeof(host_hdr), uri->scheme, uri->host, uri->port);

    char ip_str[INET6_ADDRSTRLEN];

    cci.context = lws_ctx;
    cci.address = ip_str;
    cci.port = uri->port;
    cci.path = full_path;
    cci.host = host_hdr;
    cci.ssl_connection = (use_ssl ? LCCSCF_USE_SSL : 0) | LCCSCF_HTTP_NO_FOLLOW_REDIRECT |
                         LCCSCF_H2_QUIRK_OVERFLOWS_TXCR | LCCSCF_H2_QUIRK_NGHTTP2_END_STREAM;
    cci.method = "GET";
    /* No QUIC on this path, so never offer h3 (lws's default list would). */
    cci.alpn = "h2,http/1.1";
    cci.local_protocol_name = TJS_LWS_HTTP_LOAD_PROTOCOL_NAME;
    cci.userdata = load_ctx;

    uint64_t deadline = uv_hrtime() + (uint64_t) 10 * 1000000000;

    /* localhost is often ::1 first, and the server only on 127.0.0.1. */
    for (const struct addrinfo *ai = dns_req.addrinfo; ai; ai = ai->ai_next) {
        if (ai->ai_family == AF_INET6) {
            uv_ip6_name((const struct sockaddr_in6 *) ai->ai_addr, ip_str, sizeof(ip_str));
        } else {
            uv_ip4_name((const struct sockaddr_in *) ai->ai_addr, ip_str, sizeof(ip_str));
        }

        load_ctx->done = false;
        load_ctx->connect_failed = false;

        if (!lws_client_connect_via_info(&cci)) {
            continue;
        }

        while (!load_ctx->done) {
            lws_service(lws_ctx, 250);
            if (uv_hrtime() >= deadline) {
                load_ctx->status = -2;
                load_ctx->done = true;
            }
        }

        if (!load_ctx->connect_failed) {
            break;
        }
    }

    uv_freeaddrinfo(dns_req.addrinfo);
    lws_context_destroy(lws_ctx);

    /* Free after the context is destroyed. lws may reference the parsed
     * URI strings during the connection handshake. */
    lws_parse_uri_destroy(&uri);
    tjs__free(full_path);

    return load_ctx->status;
}

#define TJS__MAX_REDIRECTS 20

/* url comes from tjs__http_url_normalize(). Returns the status of the response, or one of
 * the negative values that tjs_module_loader() has a message for. */
int tjs__lws_load_http(TJSRuntime *qrt, TBuf *dbuf, const char *url) {
    TJSHttpLoadCtx load_ctx = {
        .dbuf = dbuf,
    };

    char *redirect_url = NULL;
    int status = -1;

    for (int i = 0; i <= TJS__MAX_REDIRECTS; i++) {
        const char *current_url = redirect_url ? redirect_url : url;

        dbuf->size = 0;
        status = tjs__lws_load_http_once(qrt, &load_ctx, current_url);

        if (!load_ctx.location) {
            break;
        }

        char *next_url = tjs__http_url_normalize(load_ctx.location, current_url);
        /* fetch does not follow one with a user name in it either. But a relative
         * Location has the one of the URL that the program named. */
        bool follow = next_url && (tjs__lws_url_host(next_url) == tjs__lws_url_authority(next_url) ||
                                   tjs__lws_url_same_server(next_url, current_url));

        tjs__free(load_ctx.location);
        tjs__free(redirect_url);
        redirect_url = next_url;
        status = -1;

        if (follow && tjs__http_url_is_downgrade(url, next_url)) {
            status = -3;
            follow = false;
        }

        if (!follow) {
            break;
        }
    }

    tjs__free(redirect_url);

    return status;
}
