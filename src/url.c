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

#include "mem.h"
#include "private.h"

#include <ada_c.h>
#include <string.h>


/* Forward declarations. */

typedef struct {
    ada_url_search_params params;
    JSValue url_obj; /* back-ref to parent URL or JS_UNDEFINED */
} TJSURLSearchParams;


/*
 * URL
 */

typedef struct {
    ada_url url;
    JSValue search_params; /* cached URLSearchParams or JS_UNDEFINED */
} TJSURL;

static void tjs_url_finalizer(JSRuntime *rt, JSValue val) {
    TJSURL *u = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URL));
    if (u) {
        if (u->url) {
            ada_free(u->url);
        }
        JS_FreeValueRT(rt, u->search_params);
        js_free_rt(rt, u);
    }
}

static void tjs_url_gc_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSURL *u = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URL));
    if (u) {
        JS_MarkValue(rt, u->search_params, mark_func);
    }
}

static JSClassDef tjs_url_class = {
    "URL",
    .finalizer = tjs_url_finalizer,
    .gc_mark = tjs_url_gc_mark,
};

static TJSURL *tjs_url_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_URL));
}

static JSValue tjs_new_urlsearchparams_from_search(JSContext *ctx, const char *search, size_t len, JSValue url_obj);
static void tjs_urlsearchparams_sync_to_url(JSContext *ctx, JSValue sp_val);

static JSValue tjs_new_url(JSContext *ctx, ada_url url) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_URL));
    if (JS_IsException(obj)) {
        ada_free(url);
        return obj;
    }

    TJSURL *u = js_mallocz(ctx, sizeof(*u));
    if (!u) {
        ada_free(url);
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    u->url = url;
    u->search_params = JS_UNDEFINED;
    JS_SetOpaque(obj, u);
    return obj;
}

static JSValue tjs_url_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    size_t input_len;
    const char *input = JS_ToCStringLen(ctx, &input_len, argv[0]);
    if (!input) {
        return JS_EXCEPTION;
    }

    ada_url url;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        size_t base_len;
        const char *base = JS_ToCStringLen(ctx, &base_len, argv[1]);
        if (!base) {
            JS_FreeCString(ctx, input);
            return JS_EXCEPTION;
        }
        url = ada_parse_with_base(input, input_len, base, base_len);
        JS_FreeCString(ctx, base);
    } else {
        url = ada_parse(input, input_len);
    }

    JS_FreeCString(ctx, input);

    if (!ada_is_valid(url)) {
        ada_free(url);
        return JS_ThrowTypeError(ctx, "Invalid URL");
    }

    return tjs_new_url(ctx, url);
}

/* Update the associated URLSearchParams when URL.search changes. */
static void tjs_url_sync_search_params(JSContext *ctx, TJSURL *u) {
    if (JS_IsUndefined(u->search_params)) {
        return;
    }

    TJSURLSearchParams *sp = JS_GetOpaque2(ctx, u->search_params, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS));
    if (sp && sp->params) {
        /* ada skips the leading '?' itself. Skipping it here too would take one from the first name. */
        ada_string search = ada_get_search(u->url);
        ada_search_params_reset(sp->params, search.data, search.length);
    }
}

#define URL_GETTER(name)                                                                                               \
    static JSValue tjs_url_get_##name(JSContext *ctx, JSValue this_val) {                                              \
        TJSURL *u = tjs_url_get(ctx, this_val);                                                                        \
        if (!u)                                                                                                        \
            return JS_EXCEPTION;                                                                                       \
        ada_string s = ada_get_##name(u->url);                                                                         \
        return JS_NewStringLen(ctx, s.data, s.length);                                                                 \
    }

#define URL_SETTER_BOOL(name)                                                                                          \
    static JSValue tjs_url_set_##name(JSContext *ctx, JSValue this_val, JSValue val) {                                 \
        TJSURL *u = tjs_url_get(ctx, this_val);                                                                        \
        if (!u)                                                                                                        \
            return JS_EXCEPTION;                                                                                       \
        size_t str_len;                                                                                                \
        const char *str = JS_ToCStringLen(ctx, &str_len, val);                                                         \
        if (!str)                                                                                                      \
            return JS_EXCEPTION;                                                                                       \
        ada_set_##name(u->url, str, str_len);                                                                          \
        JS_FreeCString(ctx, str);                                                                                      \
        return JS_UNDEFINED;                                                                                           \
    }

#define URL_SETTER_VOID(name)                                                                                          \
    static JSValue tjs_url_set_##name(JSContext *ctx, JSValue this_val, JSValue val) {                                 \
        TJSURL *u = tjs_url_get(ctx, this_val);                                                                        \
        if (!u)                                                                                                        \
            return JS_EXCEPTION;                                                                                       \
        size_t str_len;                                                                                                \
        const char *str = JS_ToCStringLen(ctx, &str_len, val);                                                         \
        if (!str)                                                                                                      \
            return JS_EXCEPTION;                                                                                       \
        ada_set_##name(u->url, str, str_len);                                                                          \
        JS_FreeCString(ctx, str);                                                                                      \
        return JS_UNDEFINED;                                                                                           \
    }

URL_GETTER(href)
URL_GETTER(protocol)
URL_GETTER(username)
URL_GETTER(password)
URL_GETTER(host)
URL_GETTER(hostname)
URL_GETTER(port)
URL_GETTER(pathname)
URL_GETTER(hash)

static JSValue tjs_url_get_search(JSContext *ctx, JSValue this_val) {
    TJSURL *u = tjs_url_get(ctx, this_val);
    if (!u) {
        return JS_EXCEPTION;
    }
    ada_string s = ada_get_search(u->url);
    return JS_NewStringLen(ctx, s.data, s.length);
}

static JSValue tjs_url_get_origin(JSContext *ctx, JSValue this_val) {
    TJSURL *u = tjs_url_get(ctx, this_val);
    if (!u) {
        return JS_EXCEPTION;
    }
    ada_owned_string s = ada_get_origin(u->url);
    JSValue val = JS_NewStringLen(ctx, s.data, s.length);
    ada_free_owned_string(s);
    return val;
}

static JSValue tjs_url_set_href(JSContext *ctx, JSValue this_val, JSValue val) {
    TJSURL *u = tjs_url_get(ctx, this_val);
    if (!u) {
        return JS_EXCEPTION;
    }
    size_t str_len;
    const char *str = JS_ToCStringLen(ctx, &str_len, val);
    if (!str) {
        return JS_EXCEPTION;
    }
    bool ok = ada_set_href(u->url, str, str_len);
    JS_FreeCString(ctx, str);
    if (!ok) {
        return JS_ThrowTypeError(ctx, "Invalid URL");
    }
    tjs_url_sync_search_params(ctx, u);
    return JS_UNDEFINED;
}

URL_SETTER_BOOL(protocol)
URL_SETTER_BOOL(username)
URL_SETTER_BOOL(password)
URL_SETTER_BOOL(host)
URL_SETTER_BOOL(hostname)
URL_SETTER_BOOL(port)
URL_SETTER_BOOL(pathname)

static JSValue tjs_url_set_search(JSContext *ctx, JSValue this_val, JSValue val) {
    TJSURL *u = tjs_url_get(ctx, this_val);
    if (!u) {
        return JS_EXCEPTION;
    }
    size_t str_len;
    const char *str = JS_ToCStringLen(ctx, &str_len, val);
    if (!str) {
        return JS_EXCEPTION;
    }
    ada_set_search(u->url, str, str_len);
    JS_FreeCString(ctx, str);
    tjs_url_sync_search_params(ctx, u);
    return JS_UNDEFINED;
}

URL_SETTER_VOID(hash)

static JSValue tjs_url_get_searchParams(JSContext *ctx, JSValue this_val) {
    TJSURL *u = tjs_url_get(ctx, this_val);
    if (!u) {
        return JS_EXCEPTION;
    }

    if (JS_IsUndefined(u->search_params)) {
        ada_string search = ada_get_search(u->url);
        u->search_params = tjs_new_urlsearchparams_from_search(ctx, search.data, search.length, this_val);
        if (JS_IsException(u->search_params)) {
            u->search_params = JS_UNDEFINED;
            return JS_EXCEPTION;
        }
    }

    return JS_DupValue(ctx, u->search_params);
}

static JSValue tjs_url_toString(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    return tjs_url_get_href(ctx, this_val);
}

static JSValue tjs_url_toJSON(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    return tjs_url_get_href(ctx, this_val);
}

static JSValue tjs_url_canParse(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    size_t input_len;
    const char *input = JS_ToCStringLen(ctx, &input_len, argv[0]);
    if (!input) {
        return JS_EXCEPTION;
    }

    bool result;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        size_t base_len;
        const char *base = JS_ToCStringLen(ctx, &base_len, argv[1]);
        if (!base) {
            JS_FreeCString(ctx, input);
            return JS_EXCEPTION;
        }
        result = ada_can_parse_with_base(input, input_len, base, base_len);
        JS_FreeCString(ctx, base);
    } else {
        result = ada_can_parse(input, input_len);
    }

    JS_FreeCString(ctx, input);
    return JS_NewBool(ctx, result);
}

static JSValue tjs_url_parse_static(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    size_t input_len;
    const char *input = JS_ToCStringLen(ctx, &input_len, argv[0]);
    if (!input) {
        return JS_EXCEPTION;
    }

    ada_url url;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        size_t base_len;
        const char *base = JS_ToCStringLen(ctx, &base_len, argv[1]);
        if (!base) {
            JS_FreeCString(ctx, input);
            return JS_EXCEPTION;
        }
        url = ada_parse_with_base(input, input_len, base, base_len);
        JS_FreeCString(ctx, base);
    } else {
        url = ada_parse(input, input_len);
    }

    JS_FreeCString(ctx, input);

    if (!ada_is_valid(url)) {
        ada_free(url);
        return JS_NULL;
    }

    return tjs_new_url(ctx, url);
}

static const JSCFunctionListEntry tjs_url_proto_funcs[] = {
    TJS_CGETSET_DEF("href", tjs_url_get_href, tjs_url_set_href),
    TJS_CGETSET_DEF("origin", tjs_url_get_origin, NULL),
    TJS_CGETSET_DEF("protocol", tjs_url_get_protocol, tjs_url_set_protocol),
    TJS_CGETSET_DEF("username", tjs_url_get_username, tjs_url_set_username),
    TJS_CGETSET_DEF("password", tjs_url_get_password, tjs_url_set_password),
    TJS_CGETSET_DEF("host", tjs_url_get_host, tjs_url_set_host),
    TJS_CGETSET_DEF("hostname", tjs_url_get_hostname, tjs_url_set_hostname),
    TJS_CGETSET_DEF("port", tjs_url_get_port, tjs_url_set_port),
    TJS_CGETSET_DEF("pathname", tjs_url_get_pathname, tjs_url_set_pathname),
    TJS_CGETSET_DEF("search", tjs_url_get_search, tjs_url_set_search),
    TJS_CGETSET_DEF("searchParams", tjs_url_get_searchParams, NULL),
    TJS_CGETSET_DEF("hash", tjs_url_get_hash, tjs_url_set_hash),
    TJS_CFUNC_DEF("toString", 0, tjs_url_toString),
    TJS_CFUNC_DEF("toJSON", 0, tjs_url_toJSON),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "URL", JS_PROP_CONFIGURABLE),
};

static const JSCFunctionListEntry tjs_url_static_funcs[] = {
    TJS_CFUNC_DEF("canParse", 1, tjs_url_canParse),
    TJS_CFUNC_DEF("parse", 1, tjs_url_parse_static),
};


/*
 * URLSearchParams
 */

static void tjs_urlsearchparams_finalizer(JSRuntime *rt, JSValue val) {
    TJSURLSearchParams *sp = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URLSEARCHPARAMS));
    if (sp) {
        if (sp->params) {
            ada_free_search_params(sp->params);
        }
        JS_FreeValueRT(rt, sp->url_obj);
        js_free_rt(rt, sp);
    }
}

static void tjs_urlsearchparams_gc_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSURLSearchParams *sp = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URLSEARCHPARAMS));
    if (sp) {
        JS_MarkValue(rt, sp->url_obj, mark_func);
    }
}

static JSClassDef tjs_urlsearchparams_class = {
    "URLSearchParams",
    .finalizer = tjs_urlsearchparams_finalizer,
    .gc_mark = tjs_urlsearchparams_gc_mark,
};

static TJSURLSearchParams *tjs_urlsp_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS));
}

static JSValue tjs_new_urlsearchparams_from_search(JSContext *ctx, const char *search, size_t len, JSValue url_obj) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSURLSearchParams *sp = js_mallocz(ctx, sizeof(*sp));
    if (!sp) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    sp->params = ada_parse_search_params(search, len);
    sp->url_obj = JS_DupValue(ctx, url_obj);
    JS_SetOpaque(obj, sp);
    return obj;
}

/* Sync URLSearchParams changes back to parent URL. */
static void tjs_urlsearchparams_sync_to_url(JSContext *ctx, JSValue sp_val) {
    TJSURLSearchParams *sp = JS_GetOpaque2(ctx, sp_val, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS));
    if (!sp || JS_IsUndefined(sp->url_obj)) {
        return;
    }

    TJSURL *u = tjs_url_get(ctx, sp->url_obj);
    if (!u) {
        return;
    }

    ada_owned_string str = ada_search_params_to_string(sp->params);
    if (str.length == 0) {
        ada_clear_search(u->url);
    } else {
        ada_set_search(u->url, str.data, str.length);
    }
    ada_free_owned_string(str);
}

/* Append a pair, converting both to strings. */
static int tjs_urlsp_append(JSContext *ctx, TJSURLSearchParams *sp, JSValue name, JSValue value) {
    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, name);
    if (!key) {
        return -1;
    }
    size_t val_len;
    const char *val = JS_ToCStringLen(ctx, &val_len, value);
    if (!val) {
        JS_FreeCString(ctx, key);
        return -1;
    }

    ada_search_params_append(sp->params, key, key_len, val, val_len);
    JS_FreeCString(ctx, key);
    JS_FreeCString(ctx, val);
    return 0;
}

typedef int (*TJSIterateFn)(JSContext *ctx, JSValue item, void *arg);

/* for (const item of iterable) fn(item): QuickJS has no public API for it. method is
 * iterable[Symbol.iterator]. Stops when fn returns -1 with an exception pending. */
static int tjs_iterate(JSContext *ctx, JSValue iterable, JSValue method, TJSIterateFn fn, void *arg) {
    JSValue iter = JS_Call(ctx, method, iterable, 0, NULL);
    if (JS_IsException(iter)) {
        return -1;
    }
    if (!JS_IsObject(iter)) {
        JS_FreeValue(ctx, iter);
        JS_ThrowTypeError(ctx, "Result of the Symbol.iterator method is not an object");
        return -1;
    }

    int ret = -1;
    JSValue next = JS_GetPropertyStr(ctx, iter, "next");
    if (JS_IsException(next)) {
        goto end;
    }

    for (;;) {
        JSValue result = JS_Call(ctx, next, iter, 0, NULL);
        if (JS_IsException(result)) {
            goto end;
        }
        if (!JS_IsObject(result)) {
            JS_FreeValue(ctx, result);
            JS_ThrowTypeError(ctx, "Iterator result is not an object");
            goto end;
        }

        JSValue done_val = JS_GetPropertyStr(ctx, result, "done");
        int done = JS_ToBool(ctx, done_val);
        JS_FreeValue(ctx, done_val);
        if (done) {
            JS_FreeValue(ctx, result);
            ret = done < 0 ? -1 : 0;
            goto end;
        }

        JSValue item = JS_GetPropertyStr(ctx, result, "value");
        JS_FreeValue(ctx, result);
        if (JS_IsException(item)) {
            goto end;
        }

        int r = fn(ctx, item, arg);
        JS_FreeValue(ctx, item);
        if (r < 0) {
            break;
        }
    }

    /* The iterator can clean up, but what it throws now doesn't replace the exception of fn. */
    JSValue exc = JS_GetException(ctx);
    JSValue return_func = JS_GetPropertyStr(ctx, iter, "return");
    if (JS_IsFunction(ctx, return_func)) {
        JS_FreeValue(ctx, JS_Call(ctx, return_func, iter, 0, NULL));
    }
    JS_FreeValue(ctx, return_func);
    JS_Throw(ctx, exc);

end:
    JS_FreeValue(ctx, next);
    JS_FreeValue(ctx, iter);
    return ret;
}

typedef struct {
    JSValue items[2];
    size_t count;
} TJSURLSearchParamsPair;

static int tjs_urlsp_throw_not_a_pair(JSContext *ctx) {
    JS_ThrowTypeError(ctx, "Each query pair must be an iterable [name, value] tuple");
    return -1;
}

static int tjs_urlsp_pair_add(JSContext *ctx, JSValue item, void *arg) {
    TJSURLSearchParamsPair *pair = arg;
    /* Now, not after the last item: the conversion can run JS that changes the next one. */
    JSValue str = JS_ToString(ctx, item);
    if (JS_IsException(str)) {
        return -1;
    }
    if (pair->count < countof(pair->items)) {
        pair->items[pair->count] = str;
    } else {
        JS_FreeValue(ctx, str);
    }
    pair->count++;
    return 0;
}

static int tjs_urlsp_append_pair(JSContext *ctx, JSValue item, void *arg) {
    TJSURLSearchParams *sp = arg;
    TJSURLSearchParamsPair pair = { { JS_UNDEFINED, JS_UNDEFINED }, 0 };
    int ret;

    if (JS_IsArray(item)) {
        /* As in Node.js, which doesn't create an iterator for what nearly every pair is. */
        int64_t len;
        ret = JS_GetLength(ctx, item, &len);
        if (ret == 0 && len != countof(pair.items)) {
            return tjs_urlsp_throw_not_a_pair(ctx);
        }
        for (uint32_t i = 0; ret == 0 && i < countof(pair.items); i++) {
            JSValue value = JS_GetPropertyUint32(ctx, item, i);
            ret = JS_IsException(value) ? -1 : tjs_urlsp_pair_add(ctx, value, &pair);
            JS_FreeValue(ctx, value);
        }
    } else if (JS_IsObject(item)) {
        JSValue method = JS_GetProperty(ctx, item, TJS_GetRuntime(ctx)->builtins.symbol_iterator);
        if (JS_IsException(method)) {
            return -1;
        }
        if (!JS_IsFunction(ctx, method)) {
            JS_FreeValue(ctx, method);
            return tjs_urlsp_throw_not_a_pair(ctx);
        }
        ret = tjs_iterate(ctx, item, method, tjs_urlsp_pair_add, &pair);
        JS_FreeValue(ctx, method);
    } else {
        return tjs_urlsp_throw_not_a_pair(ctx);
    }

    if (ret == 0) {
        ret = pair.count == countof(pair.items) ? tjs_urlsp_append(ctx, sp, pair.items[0], pair.items[1])
                                                : tjs_urlsp_throw_not_a_pair(ctx);
    }
    JS_FreeValue(ctx, pair.items[0]);
    JS_FreeValue(ctx, pair.items[1]);
    return ret;
}

static int tjs_urlsp_append_record(JSContext *ctx, TJSURLSearchParams *sp, JSValue record) {
    JSPropertyEnum *props;
    uint32_t prop_count;
    /* A symbol can't be a name: converting it to a string throws. */
    int flags = JS_GPN_STRING_MASK | JS_GPN_SYMBOL_MASK | JS_GPN_ENUM_ONLY;
    if (JS_GetOwnPropertyNames(ctx, &props, &prop_count, record, flags) < 0) {
        return -1;
    }

    int ret = 0;
    for (uint32_t i = 0; i < prop_count && ret == 0; i++) {
        JSValue name = JS_AtomToValue(ctx, props[i].atom);
        JSValue value = JS_GetProperty(ctx, record, props[i].atom);
        ret = JS_IsException(value) ? -1 : tjs_urlsp_append(ctx, sp, name, value);
        JS_FreeValue(ctx, name);
        JS_FreeValue(ctx, value);
    }
    JS_FreePropertyEnum(ctx, props, prop_count);
    return ret;
}

static JSValue tjs_urlsearchparams_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    if (argc == 0 || JS_IsUndefined(argv[0])) {
        return tjs_new_urlsearchparams_from_search(ctx, "", 0, JS_UNDEFINED);
    }

    JSValue init = argv[0];
    if (!JS_IsObject(init)) {
        size_t len;
        const char *str = JS_ToCStringLen(ctx, &len, init);
        if (!str) {
            return JS_EXCEPTION;
        }
        /* ada skips a leading '?' itself. */
        JSValue obj = tjs_new_urlsearchparams_from_search(ctx, str, len, JS_UNDEFINED);
        JS_FreeCString(ctx, str);
        return obj;
    }

    TJSURLSearchParams *other = JS_GetOpaque(init, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS));
    if (other) {
        ada_owned_string str = ada_search_params_to_string(other->params);
        JSValue obj = tjs_new_urlsearchparams_from_search(ctx, str.data, str.length, JS_UNDEFINED);
        ada_free_owned_string(str);
        return obj;
    }

    JSValue method = JS_GetProperty(ctx, init, TJS_GetRuntime(ctx)->builtins.symbol_iterator);
    if (JS_IsException(method)) {
        return JS_EXCEPTION;
    }

    JSValue obj = tjs_new_urlsearchparams_from_search(ctx, "", 0, JS_UNDEFINED);
    if (JS_IsException(obj)) {
        JS_FreeValue(ctx, method);
        return obj;
    }
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, obj);

    int ret;
    if (JS_IsUndefined(method) || JS_IsNull(method)) {
        ret = tjs_urlsp_append_record(ctx, sp, init);
    } else if (JS_IsFunction(ctx, method)) {
        ret = tjs_iterate(ctx, init, method, tjs_urlsp_append_pair, sp);
    } else {
        JS_ThrowTypeError(ctx, "Query pairs must be iterable");
        ret = -1;
    }
    JS_FreeValue(ctx, method);
    if (ret < 0) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }
    return obj;
}

static JSValue tjs_urlsearchparams_append(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp || tjs_urlsp_append(ctx, sp, argv[0], argv[1]) < 0) {
        return JS_EXCEPTION;
    }
    tjs_urlsearchparams_sync_to_url(ctx, this_val);
    return JS_UNDEFINED;
}

static JSValue tjs_urlsearchparams_delete(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, argv[0]);
    if (!key) {
        return JS_EXCEPTION;
    }

    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        size_t val_len;
        const char *val = JS_ToCStringLen(ctx, &val_len, argv[1]);
        if (!val) {
            JS_FreeCString(ctx, key);
            return JS_EXCEPTION;
        }
        ada_search_params_remove_value(sp->params, key, key_len, val, val_len);
        JS_FreeCString(ctx, val);
    } else {
        ada_search_params_remove(sp->params, key, key_len);
    }

    JS_FreeCString(ctx, key);
    tjs_urlsearchparams_sync_to_url(ctx, this_val);
    return JS_UNDEFINED;
}

static JSValue tjs_urlsearchparams_get_method(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, argv[0]);
    if (!key) {
        return JS_EXCEPTION;
    }

    if (!ada_search_params_has(sp->params, key, key_len)) {
        JS_FreeCString(ctx, key);
        return JS_NULL;
    }

    ada_string val = ada_search_params_get(sp->params, key, key_len);
    JS_FreeCString(ctx, key);
    return JS_NewStringLen(ctx, val.data, val.length);
}

static JSValue tjs_urlsearchparams_getAll(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, argv[0]);
    if (!key) {
        return JS_EXCEPTION;
    }

    ada_strings strs = ada_search_params_get_all(sp->params, key, key_len);
    JS_FreeCString(ctx, key);

    size_t len = ada_strings_size(strs);
    JSValue arr = JS_NewArray(ctx);
    for (size_t i = 0; i < len; i++) {
        ada_string s = ada_strings_get(strs, i);
        JS_SetPropertyUint32(ctx, arr, i, JS_NewStringLen(ctx, s.data, s.length));
    }
    ada_free_strings(strs);
    return arr;
}

static JSValue tjs_urlsearchparams_has(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, argv[0]);
    if (!key) {
        return JS_EXCEPTION;
    }

    bool result;
    if (argc > 1 && !JS_IsUndefined(argv[1])) {
        size_t val_len;
        const char *val = JS_ToCStringLen(ctx, &val_len, argv[1]);
        if (!val) {
            JS_FreeCString(ctx, key);
            return JS_EXCEPTION;
        }
        result = ada_search_params_has_value(sp->params, key, key_len, val, val_len);
        JS_FreeCString(ctx, val);
    } else {
        result = ada_search_params_has(sp->params, key, key_len);
    }

    JS_FreeCString(ctx, key);
    return JS_NewBool(ctx, result);
}

static JSValue tjs_urlsearchparams_set(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    size_t key_len;
    const char *key = JS_ToCStringLen(ctx, &key_len, argv[0]);
    if (!key) {
        return JS_EXCEPTION;
    }
    size_t val_len;
    const char *val = JS_ToCStringLen(ctx, &val_len, argv[1]);
    if (!val) {
        JS_FreeCString(ctx, key);
        return JS_EXCEPTION;
    }

    ada_search_params_set(sp->params, key, key_len, val, val_len);
    JS_FreeCString(ctx, key);
    JS_FreeCString(ctx, val);
    tjs_urlsearchparams_sync_to_url(ctx, this_val);
    return JS_UNDEFINED;
}

static JSValue tjs_urlsearchparams_sort(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    ada_search_params_sort(sp->params);
    tjs_urlsearchparams_sync_to_url(ctx, this_val);
    return JS_UNDEFINED;
}

static JSValue tjs_urlsearchparams_toString(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    ada_owned_string str = ada_search_params_to_string(sp->params);
    JSValue val = JS_NewStringLen(ctx, str.data, str.length);
    ada_free_owned_string(str);
    return val;
}

/* What entries(), keys() and values() return. */
typedef enum {
    TJS_URLSP_ENTRIES,
    TJS_URLSP_KEYS,
    TJS_URLSP_VALUES,
} TJSURLSearchParamsIteratorKind;

typedef struct {
    ada_url_search_params_entries_iter iter;
    JSValue params_obj; /* iter points into its params */
    TJSURLSearchParamsIteratorKind kind;
} TJSURLSearchParamsIterator;

static void tjs_urlsearchparams_iterator_finalizer(JSRuntime *rt, JSValue val) {
    TJSURLSearchParamsIterator *it = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URLSEARCHPARAMS_ITERATOR));
    if (it) {
        ada_free_search_params_entries_iter(it->iter);
        JS_FreeValueRT(rt, it->params_obj);
        js_free_rt(rt, it);
    }
}

static void tjs_urlsearchparams_iterator_gc_mark(JSRuntime *rt, JSValue val, JS_MarkFunc *mark_func) {
    TJSURLSearchParamsIterator *it = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_URLSEARCHPARAMS_ITERATOR));
    if (it) {
        JS_MarkValue(rt, it->params_obj, mark_func);
    }
}

static JSClassDef tjs_urlsearchparams_iterator_class = {
    "URLSearchParams Iterator",
    .finalizer = tjs_urlsearchparams_iterator_finalizer,
    .gc_mark = tjs_urlsearchparams_iterator_gc_mark,
};

static JSValue tjs_urlsearchparams_iterate(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS_ITERATOR));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSURLSearchParamsIterator *it = js_mallocz(ctx, sizeof(*it));
    if (!it) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    it->iter = ada_search_params_get_entries(sp->params);
    it->params_obj = JS_DupValue(ctx, this_val);
    it->kind = magic;
    JS_SetOpaque(obj, it);
    return obj;
}

static JSValue tjs_urlsearchparams_iterator_next(JSContext *ctx,
                                                 JSValue this_val,
                                                 int argc,
                                                 JSValue *argv,
                                                 int *pdone,
                                                 int magic) {
    TJSURLSearchParamsIterator *it =
        JS_GetOpaque2(ctx, this_val, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS_ITERATOR));
    if (!it) {
        return JS_EXCEPTION;
    }

    if (!ada_search_params_entries_iter_has_next(it->iter)) {
        *pdone = true;
        return JS_UNDEFINED;
    }

    *pdone = false;

    ada_string_pair pair = ada_search_params_entries_iter_next(it->iter);
    if (it->kind == TJS_URLSP_KEYS) {
        return JS_NewStringLen(ctx, pair.key.data, pair.key.length);
    }
    if (it->kind == TJS_URLSP_VALUES) {
        return JS_NewStringLen(ctx, pair.value.data, pair.value.length);
    }

    JSValue entry[] = {
        JS_NewStringLen(ctx, pair.key.data, pair.key.length),
        JS_NewStringLen(ctx, pair.value.data, pair.value.length),
    };
    if (JS_IsException(entry[0]) || JS_IsException(entry[1])) {
        JS_FreeValue(ctx, entry[0]);
        JS_FreeValue(ctx, entry[1]);
        return JS_EXCEPTION;
    }
    return JS_NewArrayFrom(ctx, countof(entry), entry);
}

static const JSCFunctionListEntry tjs_urlsearchparams_iterator_proto_funcs[] = {
    TJS_ITERATOR_NEXT_DEF("next", 0, tjs_urlsearchparams_iterator_next, 0),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "URLSearchParams Iterator", JS_PROP_CONFIGURABLE),
};

static JSValue tjs_urlsearchparams_forEach(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }

    JSValue callback = argv[0];
    JSValue this_arg = argc > 1 ? argv[1] : JS_UNDEFINED;

    ada_url_search_params_entries_iter iter = ada_search_params_get_entries(sp->params);
    while (ada_search_params_entries_iter_has_next(iter)) {
        ada_string_pair pair = ada_search_params_entries_iter_next(iter);
        JSValue args[3];
        args[0] = JS_NewStringLen(ctx, pair.value.data, pair.value.length);
        args[1] = JS_NewStringLen(ctx, pair.key.data, pair.key.length);
        args[2] = JS_DupValue(ctx, this_val);
        JSValue ret = JS_Call(ctx, callback, this_arg, 3, args);
        JS_FreeValue(ctx, args[0]);
        JS_FreeValue(ctx, args[1]);
        JS_FreeValue(ctx, args[2]);
        if (JS_IsException(ret)) {
            ada_free_search_params_entries_iter(iter);
            return JS_EXCEPTION;
        }
        JS_FreeValue(ctx, ret);
    }
    ada_free_search_params_entries_iter(iter);
    return JS_UNDEFINED;
}

static JSValue tjs_urlsearchparams_get_size(JSContext *ctx, JSValue this_val) {
    TJSURLSearchParams *sp = tjs_urlsp_get(ctx, this_val);
    if (!sp) {
        return JS_EXCEPTION;
    }
    return JS_NewUint32(ctx, (uint32_t) ada_search_params_size(sp->params));
}

static const JSCFunctionListEntry tjs_urlsearchparams_proto_funcs[] = {
    TJS_CFUNC_DEF("append", 2, tjs_urlsearchparams_append),
    TJS_CFUNC_DEF("delete", 1, tjs_urlsearchparams_delete),
    TJS_CFUNC_DEF("get", 1, tjs_urlsearchparams_get_method),
    TJS_CFUNC_DEF("getAll", 1, tjs_urlsearchparams_getAll),
    TJS_CFUNC_DEF("has", 1, tjs_urlsearchparams_has),
    TJS_CFUNC_DEF("set", 2, tjs_urlsearchparams_set),
    TJS_CFUNC_DEF("sort", 0, tjs_urlsearchparams_sort),
    TJS_CFUNC_DEF("toString", 0, tjs_urlsearchparams_toString),
    TJS_CFUNC_MAGIC_DEF("entries", 0, tjs_urlsearchparams_iterate, TJS_URLSP_ENTRIES),
    TJS_CFUNC_MAGIC_DEF("keys", 0, tjs_urlsearchparams_iterate, TJS_URLSP_KEYS),
    TJS_CFUNC_MAGIC_DEF("values", 0, tjs_urlsearchparams_iterate, TJS_URLSP_VALUES),
    JS_ALIAS_DEF("[Symbol.iterator]", "entries"),
    TJS_CFUNC_DEF("forEach", 1, tjs_urlsearchparams_forEach),
    TJS_CGETSET_DEF("size", tjs_urlsearchparams_get_size, NULL),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "URLSearchParams", JS_PROP_CONFIGURABLE),
};


/*
 * Module init
 */

/* Parse url, relative to base unless that is NULL, and serialize it, which leaves no
 * character in it that could end a request line. Returns NULL if it is not a valid
 * http: or https: URL. Free the result with tjs__free(). */
char *tjs__http_url_normalize(const char *url, const char *base) {
    ada_url u = base ? ada_parse_with_base(url, strlen(url), base, strlen(base)) : ada_parse(url, strlen(url));
    char *ret = NULL;

    if (ada_is_valid(u)) {
        ada_string protocol = ada_get_protocol(u);

        if ((protocol.length == 5 && !memcmp(protocol.data, "http:", 5)) ||
            (protocol.length == 6 && !memcmp(protocol.data, "https:", 6))) {
            ada_string href = ada_get_href(u);

            ret = tjs__malloc(href.length + 1);
            CHECK_NOT_NULL(ret);
            memcpy(ret, href.data, href.length);
            ret[href.length] = '\0';
        }
    }

    ada_free(u);

    return ret;
}

/* Whether to is a plain HTTP URL and from is not. Loading code from there would give up
 * what HTTPS is for: that nobody can replace it on the way. Both URLs are the way that
 * tjs__http_url_normalize() writes them. */
bool tjs__http_url_is_downgrade(const char *from, const char *to) {
    return !strncmp(from, "https:", 6) && !strncmp(to, "http:", 5);
}

void tjs__mod_url_init(JSContext *ctx, JSValue ns) {
    JSValue proto, obj;

    /* URL */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_URL, &tjs_url_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_url_proto_funcs, countof(tjs_url_proto_funcs));
    obj = JS_NewCFunction2(ctx, tjs_url_constructor, "URL", 1, JS_CFUNC_constructor, 0);
    JS_SetPropertyFunctionList(ctx, obj, tjs_url_static_funcs, countof(tjs_url_static_funcs));
    JS_SetConstructor(ctx, obj, proto);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_URL), proto);
    JS_DefinePropertyValueStr(ctx, ns, "URL", obj, JS_PROP_C_W_E);

    /* URLSearchParams */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_URLSEARCHPARAMS, &tjs_urlsearchparams_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_urlsearchparams_proto_funcs, countof(tjs_urlsearchparams_proto_funcs));
    obj = JS_NewCFunction2(ctx, tjs_urlsearchparams_constructor, "URLSearchParams", 0, JS_CFUNC_constructor, 0);
    JS_SetConstructor(ctx, obj, proto);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS), proto);
    JS_DefinePropertyValueStr(ctx, ns, "URLSearchParams", obj, JS_PROP_C_W_E);

    /* URLSearchParams Iterator */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_URLSEARCHPARAMS_ITERATOR, &tjs_urlsearchparams_iterator_class), 0);
    JSValue global = JS_GetGlobalObject(ctx);
    JSValue iterator = JS_GetPropertyStr(ctx, global, "Iterator");
    JSValue iterator_proto = JS_GetPropertyStr(ctx, iterator, "prototype");
    proto = JS_NewObjectProto(ctx, iterator_proto);
    JS_SetPropertyFunctionList(ctx,
                               proto,
                               tjs_urlsearchparams_iterator_proto_funcs,
                               countof(tjs_urlsearchparams_iterator_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_URLSEARCHPARAMS_ITERATOR), proto);
    JS_FreeValue(ctx, iterator_proto);
    JS_FreeValue(ctx, iterator);
    JS_FreeValue(ctx, global);
}
