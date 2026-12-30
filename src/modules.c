/*
 * txiki.js
 *
 * Copyright (c) 2019-present Saúl Ibarra Corretgé <s@saghul.net>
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
#include "quickjs.h"
#include "tjs.h"
#include "utils.h"

#include <ctype.h>
#include <string.h>


static bool tjs__is_http_url(const char *s) {
    return strncasecmp(s, "http://", 7) == 0 || strncasecmp(s, "https://", 8) == 0;
}

static int default_module_init(JSContext *ctx, JSModuleDef *m) {
    JSValue val;
    val = JS_GetModulePrivateValue(ctx, m);
    JS_SetModuleExport(ctx, m, "default", val);
    return 0;
}

static JSModuleDef *create_default_module(JSContext *ctx, const char *module_name, JSValue val) {
    JSModuleDef *m;
    m = JS_NewCModule(ctx, module_name, default_module_init);
    if (!m) {
        JS_FreeValue(ctx, val);
        return NULL;
    }
    /* only export the "default" symbol which will contain the val object */
    JS_AddModuleExport(ctx, m, "default");
    JS_SetModulePrivateValue(ctx, m, val);
    return m;
}

enum {
    JS_IMPORT_TYPE_JS,
    JS_IMPORT_TYPE_JSON,
    JS_IMPORT_TYPE_TEXT,
    JS_IMPORT_TYPE_BYTES,
};

/* The type of a module that is imported without a type attribute. */
static int default_module_type(const char *module_name) {
    size_t len = tjs__is_http_url(module_name) ? strcspn(module_name, "?#") : strlen(module_name);

    return len >= 5 && !memcmp(module_name + len - 5, ".json", 5) ? JS_IMPORT_TYPE_JSON : JS_IMPORT_TYPE_JS;
}

/* return the JS_IMPORT_TYPE_* of a module, -1 on error */
static int detect_module_type(JSContext *ctx, const char *module_name, JSValueConst attributes) {
    JSValue str;
    const char *cstr;
    size_t len;
    int res;

    if (JS_IsUndefined(attributes)) {
        return default_module_type(module_name);
    }
    str = JS_GetPropertyStr(ctx, attributes, "type");
    if (JS_IsException(str)) {
        return -1;
    }
    if (!JS_IsString(str)) {
        JS_FreeValue(ctx, str);
        return default_module_type(module_name);
    }
    cstr = JS_ToCStringLen(ctx, &len, str);
    JS_FreeValue(ctx, str);
    if (!cstr) {
        return -1;
    }
    if (len == 4 && !memcmp(cstr, "json", len)) {
        res = JS_IMPORT_TYPE_JSON;
    } else if (len == 4 && !memcmp(cstr, "text", len)) {
        res = JS_IMPORT_TYPE_TEXT;
    } else if (len == 5 && !memcmp(cstr, "bytes", len)) {
        res = JS_IMPORT_TYPE_BYTES;
    } else {
        /* unknown type - throw error */
        JS_ThrowTypeError(ctx, "unsupported module type: '%s'", cstr);
        res = -1;
    }
    JS_FreeCString(ctx, cstr);
    return res;
}

/* in order to conform with the specification, only the keys should be
   tested and not the associated values. */
int tjs_module_attr_checker(JSContext *ctx, void *opaque, JSValueConst attributes) {
    JSPropertyEnum *tab;
    uint32_t i, len;
    int ret;
    const char *cstr;
    size_t cstr_len;

    if (JS_GetOwnPropertyNames(ctx, &tab, &len, attributes, JS_GPN_ENUM_ONLY | JS_GPN_STRING_MASK)) {
        return -1;
    }
    ret = 0;
    for (i = 0; i < len; i++) {
        cstr = JS_AtomToCStringLen(ctx, &cstr_len, tab[i].atom);
        if (!cstr) {
            ret = -1;
            break;
        }
        if (!(cstr_len == 4 && !memcmp(cstr, "type", cstr_len))) {
            JS_ThrowTypeError(ctx, "import attribute '%s' is not supported", cstr);
            ret = -1;
        }
        JS_FreeCString(ctx, cstr);
        if (ret) {
            break;
        }
    }
    JS_FreePropertyEnum(ctx, tab, len);
    return ret;
}

JSModuleDef *tjs_module_loader(JSContext *ctx, const char *module_name, void *opaque, JSValueConst attributes) {
    static const char http[] = "http://";
    static const char https[] = "https://";
    static const char tjs_prefix[] = "tjs:";
    static const char neko_prefix[] = "neko:";
    static const char tjs_internal_prefix[] = "tjs:internal/";
    static const char bom[] = "\xef\xbb\xbf";

    JSModuleDef *m;
    JSValue val;
    size_t bom_len;
    int r;
    int type;
    bool use_realpath = false;
    TBuf dbuf;

    if (strncmp(tjs_internal_prefix, module_name, strlen(tjs_internal_prefix)) == 0) {
        TJSRuntime *qrt = TJS_GetRuntime(ctx);
        CHECK_NOT_NULL(qrt);
        if (strcmp(module_name, "tjs:internal/core") == 0) {
            return create_default_module(ctx, module_name, JS_DupValue(ctx, qrt->builtins.internal_core));
        }
        if (strcmp(module_name, "tjs:internal/worker") == 0) {
            return create_default_module(ctx, module_name, JS_DupValue(ctx, qrt->builtins.internal_message_pipe));
        }
        return tjs__load_builtin(ctx, module_name);
    }

    if (strncmp(tjs_prefix, module_name, strlen(tjs_prefix)) == 0) {
        return tjs__load_builtin(ctx, module_name);
    }

    /* The normalizer already renamed the neko: modules that exist, so this throws
     * instead of treating the name as a file path. */
    if (strncmp(neko_prefix, module_name, strlen(neko_prefix)) == 0) {
        return tjs__load_builtin(ctx, module_name);
    }

    type = detect_module_type(ctx, module_name, attributes);
    if (type < 0) {
        return NULL;
    }

    tbuf_init(ctx, &dbuf);

    if (strncmp(http, module_name, strlen(http)) == 0 || strncmp(https, module_name, strlen(https)) == 0) {
        TJSRuntime *qrt = TJS_GetRuntime(ctx);
        r = tjs__lws_load_http(qrt, &dbuf, module_name);
        if (r != 200) {
            if (r == -2) {
                val = JS_ThrowReferenceError(ctx, "could not load '%s': request timed out", module_name);
            } else if (r == -3) {
                val = JS_ThrowReferenceError(ctx, "could not load '%s': redirected to http:", module_name);
            } else if (r < 0) {
                val = JS_ThrowReferenceError(ctx, "could not load '%s': network error", module_name);
            } else {
                /* http error */
                val = JS_ThrowReferenceError(ctx, "could not load '%s': %d", module_name, r);
            }
            goto after_load;
        }
        use_realpath = false;
    } else {
        r = tjs__load_file(ctx, &dbuf, module_name);
        if (r != 0) {
            val = JS_ThrowReferenceError(ctx, "could not load '%s'", module_name);
            goto after_load;
        }
        use_realpath = true;
    }

    /* Add null termination, required by JS_Eval / JS_ParseJSON. */
    tbuf_putc(&dbuf, '\0');

    /* As in Node.js, neither JSON nor text gets the byte order mark. JS_Eval takes it as white space. */
    bom_len = strncmp((char *) dbuf.buf, bom, strlen(bom)) == 0 ? strlen(bom) : 0;

    /* Now load the module for real. */
    switch (type) {
        case JS_IMPORT_TYPE_JS:
            val = JS_Eval(ctx,
                          (char *) dbuf.buf,
                          dbuf.size - 1,
                          module_name,
                          JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
            break;
        case JS_IMPORT_TYPE_JSON:
            val = JS_ParseJSON(ctx, (char *) dbuf.buf + bom_len, dbuf.size - 1 - bom_len, module_name);
            break;
        case JS_IMPORT_TYPE_TEXT:
            val = JS_NewStringLen(ctx, (char *) dbuf.buf + bom_len, dbuf.size - 1 - bom_len);
            break;
        case JS_IMPORT_TYPE_BYTES:
            val = TJS_NewUint8Array(ctx, dbuf.buf, dbuf.size - 1);
            break;
        default:
            val = JS_ThrowPlainError(ctx, "unsupported import type");
            break;
    }

after_load:
    if (type != JS_IMPORT_TYPE_BYTES) {
        tbuf_free(&dbuf);
    }

    if (JS_IsException(val)) {
        return NULL;
    }

    if (type == JS_IMPORT_TYPE_JS) {
        r = js_module_set_import_meta(ctx, val, use_realpath, false);
        if (r != 0) {
            JS_FreeValue(ctx, val);
            return NULL;
        }

        /* the module is already referenced, so we must free it */
        m = JS_VALUE_GET_PTR(val);
        JS_FreeValue(ctx, val);
    } else {
        m = create_default_module(ctx, module_name, val);
    }

    return m;
}

#define TJS__PATHSEP_POSIX '/'
#if defined(_WIN32)
#define TJS__PATHSEP     '\\'
#define TJS__PATHSEP_STR "\\"
#else
#define TJS__PATHSEP     '/'
#define TJS__PATHSEP_STR "/"
#endif

/* The length of what '..' can't remove from a path: '/', and on Windows also 'C:\', 'C:' and
 * '\\server\share\'. */
static size_t tjs__path_root_len(const char *path) {
    size_t len = 0;

#if defined(_WIN32)
    if (path[0] == TJS__PATHSEP && path[1] == TJS__PATHSEP) {
        len = 2 + strcspn(path + 2, TJS__PATHSEP_STR);
        if (path[len]) {
            len++;
        }
        len += strcspn(path + len, TJS__PATHSEP_STR);
    } else if (path[0] && path[1] == ':') {
        len = 2;
    }
#endif

    return path[len] == TJS__PATHSEP ? len + 1 : len;
}

/* Returns NULL if nothing is there. On Linux, /dev/stdin and /dev/fd/N have no real path either
 * when they are a pipe or a deleted file. Free the result with tjs__free(). */
static char *tjs__realpath(const char *path) {
    uv_fs_t req;
    char *ret = NULL;

    if (uv_fs_realpath(NULL, &req, path, NULL) == 0) {
        ret = tjs__strdup(req.ptr);
    }
    uv_fs_req_cleanup(&req);

    return ret;
}

/* Leaves the last part of a path as it is, and the directories that don't exist. */
static char *tjs__realpath_dirs(const char *path) {
    size_t root_len = tjs__path_root_len(path);
    size_t len = strlen(path);
    char *dir = tjs__strdup(path);
    char *real = NULL;
    char *ret = NULL;

    if (!dir) {
        return NULL;
    }

    do {
        if (len > root_len) {
            len--;
        }
        while (len > root_len && dir[len - 1] != TJS__PATHSEP) {
            len--;
        }
        dir[len] = '\0';
        real = tjs__realpath(len > 0 ? dir : ".");
    } while (!real && len > root_len);

    if (real) {
        size_t real_len = strlen(real);
        size_t size = real_len + 1 + strlen(path + len) + 1;

        ret = tjs__malloc(size);
        if (ret) {
            const char *sep = real[real_len - 1] == TJS__PATHSEP ? "" : TJS__PATHSEP_STR;
            snprintf(ret, size, "%s%s%s", real, sep, path + len);
        }
    }

    tjs__free(real);
    tjs__free(dir);

    return ret;
}

static char *tjs__realpath_or_dirs(const char *path) {
    char *real = tjs__realpath(path);

    return real ? real : tjs__realpath_dirs(path);
}

/* Escapes the same characters as pathToFileURL() in Node.js. The result is js_malloc'd. */
static char *tjs__path_to_file_url(JSContext *ctx, const char *path) {
    static const char scheme[] = "file://";
    static const char hex[] = "0123456789ABCDEF";
    static const char unescaped[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!$&'()*+,-./:;=@_";

    char *url = js_malloc(ctx, strlen(scheme) + 1 + strlen(path) * 3 + 1);
    if (!url) {
        return NULL;
    }

    strcpy(url, scheme);
    char *q = url + strlen(scheme);

    /* C:\x.js becomes file:///C:/x.js. For \\host\x.js, the result is file:////host/x.js,
     * because tjs__file_url_to_path() refuses URLs with a host. */
    if (path[0] != TJS__PATHSEP) {
        *q++ = '/';
    }

    for (; *path; path++) {
        unsigned char c = *path == TJS__PATHSEP ? TJS__PATHSEP_POSIX : *path;
        if (strchr(unescaped, c)) {
            *q++ = c;
        } else {
            *q++ = '%';
            *q++ = hex[c >> 4];
            *q++ = hex[c & 15];
        }
    }
    *q = '\0';

    return url;
}

int js_module_set_import_meta(JSContext *ctx, JSValue func_val, bool use_realpath, bool is_main) {
    JSModuleDef *m;
    char *module_path = NULL;
    const char *module_basename = NULL;
    JSValue meta_obj, url;
    JSAtom module_name_atom;
    const char *module_name;

    CHECK_EQ(JS_VALUE_GET_TAG(func_val), JS_TAG_MODULE);
    m = JS_VALUE_GET_PTR(func_val);

    module_name_atom = JS_GetModuleName(ctx, m);
    module_name = JS_AtomToCString(ctx, module_name_atom);
#if 0
    fprintf(stdout, "XXX loaded module: %s\n", module_name);
#endif
    JS_FreeAtom(ctx, module_name_atom);
    if (!module_name) {
        return -1;
    }

    /* realpath() cannot be used with builtin modules
        because the corresponding module source code is not
        necessarily present */
    if (use_realpath) {
        module_path = tjs__realpath_or_dirs(module_name);
        if (!module_path) {
            JS_ThrowTypeError(ctx, "realpath failure");
            JS_FreeCString(ctx, module_name);
            return -1;
        }
        module_basename = strrchr(module_path, TJS__PATHSEP) + 1;

        char *file_url = tjs__path_to_file_url(ctx, module_path);
        if (!file_url) {
            tjs__free(module_path);
            JS_FreeCString(ctx, module_name);
            return -1;
        }
        url = JS_NewString(ctx, file_url);
        js_free(ctx, file_url);
    } else {
        /* the URL of an HTTP module can be longer than a path */
        url = JS_NewString(ctx, module_name);
    }

    JS_FreeCString(ctx, module_name);

    meta_obj = JS_GetImportMeta(ctx, m);
    if (JS_IsException(meta_obj)) {
        tjs__free(module_path);
        JS_FreeValue(ctx, url);
        return -1;
    }
    JS_DefinePropertyValueStr(ctx, meta_obj, "url", url, JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, meta_obj, "main", JS_NewBool(ctx, is_main), JS_PROP_C_W_E);
    if (use_realpath) {
        size_t dirname_len = module_basename - 1 - module_path;
        JSValue dirname = JS_NewStringLen(ctx, module_path, dirname_len);
        JS_DefinePropertyValueStr(ctx, meta_obj, "dirname", dirname, JS_PROP_C_W_E);
        JS_DefinePropertyValueStr(ctx, meta_obj, "basename", JS_NewString(ctx, module_basename), JS_PROP_C_W_E);
        JS_DefinePropertyValueStr(ctx, meta_obj, "path", JS_NewString(ctx, module_path), JS_PROP_C_W_E);
    }
    tjs__free(module_path);
    JS_FreeValue(ctx, meta_obj);
    return 0;
}

static inline void tjs__normalize_pathsep(char *name) {
#if defined(_WIN32)
    char *p;

    for (p = name; *p; p++) {
        if (p[0] == TJS__PATHSEP_POSIX) {
            p[0] = TJS__PATHSEP;
        }
    }
#else
    (void) name;
#endif
}

/* Whether a name starts with a scheme, like app:///x.js and tjs:path do. C: is a drive. */
static bool tjs__has_scheme(const char *name) {
    size_t len = strspn(name, "+-.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz");

    return len > 1 && isalpha((unsigned char) name[0]) && name[len] == ':';
}

/* The same as tjs__path_root_len() for a URL: 'app://host/', or 'app://' in app://x.js. It is 0
 * for a name like virtual:x/y.js, where '..' removes 'virtual:x' as in a path. */
static size_t tjs__url_root_len(const char *url) {
    size_t len = strcspn(url, ":") + 1;

    if (url[len] != '/') {
        return 0;
    }
    if (url[++len] != '/') {
        return len;
    }
    len++;

    size_t host_len = strcspn(url + len, "/?#");

    return url[len + host_len] == '/' ? len + host_len + 1 : len;
}

/* The result is never longer than the name. A URL without '.' and '..' stays as it is, with
 * its repeated separators. */
static void tjs__remove_dot_segments(char *name, size_t root_len, bool is_url) {
    const char sep = is_url ? '/' : TJS__PATHSEP;
    bool rooted = root_len > 0 && name[root_len - 1] == sep;
    char *start = name + root_len;
    char *end = start + (is_url ? strcspn(start, "?#") : strlen(start));
    char *in = start, *out = start;
    char *floor = start; /* the end of the leading '..' that have to stay */
    char *first = start; /* where the first segment that stays was */

    while (in < end) {
        char *next = memchr(in, sep, end - in);
        size_t len = (next ? next : end) - in;
        size_t size = next ? len + 1 : len;
        bool is_dot = len == 1 && in[0] == '.';
        bool is_dotdot = len == 2 && in[0] == '.' && in[1] == '.';

        if (is_dotdot && out > floor) {
            do {
                out--;
            } while (out > floor && out[-1] != sep);
        } else if (!is_dot && !(is_dotdot && rooted) && !(len == 0 && (!is_url || out == name))) {
            if (out == start) {
                first = in;
            }
            /* With its separator, because once.js/ and once.js/. must not load once.js. */
            memmove(out, in, size);
            out += size;
            if (is_dotdot) {
                floor = out;
            }
        }

        in += size;
    }

    if (out == name && end > name) {
        *out++ = '.';
    }
    memmove(out, end, strlen(end) + 1);

    /* ./tjs:x and x/../http://host are files, not what they look like without the start. */
    if (root_len == 0 && first > start && (tjs__has_scheme(name) || tjs__path_root_len(name) > 0)) {
        memmove(name + 2, name, strlen(name) + 1);
        name[0] = '.';
        name[1] = TJS__PATHSEP;
    }
}

/* QuickJS caches modules by name, so all names of a module have to become the same one. As in
 * Node, x/.. goes away without a look at the disk, where x can be a symlink or missing. */
void tjs__normalize_module_name(char *name) {
    if (tjs__has_scheme(name)) {
        tjs__remove_dot_segments(name, tjs__url_root_len(name), true);
    }

    /* virtual:x/../y.js has become a path. */
    if (!tjs__has_scheme(name)) {
        tjs__normalize_pathsep(name);
        tjs__remove_dot_segments(name, tjs__path_root_len(name), false);
    }
}

/* Writes an absolute path as it looks from an absolute directory. Frees the path. */
static char *tjs__relative_path(char *path, const char *dir) {
    if (!path || !dir) {
        tjs__free(path);
        return NULL;
    }

    size_t i, common = 0;
    for (i = 0; dir[i] && dir[i] == path[i]; i++) {
        if (dir[i] == TJS__PATHSEP) {
            common = i + 1;
        }
    }

    const char *rest = dir + common;
    if (!dir[i] && path[i] == TJS__PATHSEP) {
        common = i + 1;
        rest = "";
    }

    /* From one drive of Windows to another, there is no relative path. */
    if (common < tjs__path_root_len(dir)) {
        return path;
    }

    size_t depth = *rest ? 1 : 0;
    for (; *rest; rest++) {
        if (*rest == TJS__PATHSEP) {
            depth++;
        }
    }

    char *name = tjs__malloc(2 + 3 * depth + strlen(path + common) + 1);
    if (name) {
        /* The './' stays in front of a file called tjs:x. */
        strcpy(name, "." TJS__PATHSEP_STR);
        while (depth-- > 0) {
            strcat(name, ".." TJS__PATHSEP_STR);
        }
        strcat(name, path + common);
        tjs__normalize_module_name(name);
    }

    tjs__free(path);

    return name;
}

/* Turns a real path into a name like the given one, which can be relative. Frees the path. */
static char *tjs__real_path_to_name(char *path, const char *like) {
    if (!path || tjs__path_root_len(like) > 0) {
        return path;
    }

    char *cwd = tjs__realpath(".");
    char *name = tjs__relative_path(path, cwd);
    tjs__free(cwd);

    return name;
}

/* The js_malloc'd name of a module in module_names or module_imports, if it is still loaded. */
static char *tjs__loaded_module_name(JSContext *ctx, JSValueConst names, const char *key) {
    JSValue value = JS_GetPropertyStr(ctx, names, key);
    char *ret = NULL;

    if (JS_IsString(value)) {
        const char *name = JS_ToCString(ctx, value);
        if (name && JS_HasModule(ctx, name)) {
            ret = js_strdup(ctx, name);
        }
        JS_FreeCString(ctx, name);
    }
    JS_FreeValue(ctx, value);

    return ret;
}

/* The same for the module that a path stands for. */
static char *tjs__known_module_name(JSContext *ctx, const char *path) {
    return tjs__loaded_module_name(ctx, TJS_GetRuntime(ctx)->module_names, path);
}

static void tjs__set_module_name(JSContext *ctx, const char *path, const char *name) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    JS_SetPropertyStr(ctx, qrt->module_names, path, JS_NewString(ctx, name));
}

/* A file that code with a relative name imports can import that code by such a name again. This
 * gives the js_malloc'd directory that these names start from, or NULL for any other file. */
static char *tjs__module_dir(JSContext *ctx, const char *name) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    JSValue value = JS_GetPropertyStr(ctx, qrt->module_dirs, name);
    const char *dir = JS_IsString(value) ? JS_ToCString(ctx, value) : NULL;
    char *ret = dir ? js_strdup(ctx, dir) : NULL;

    JS_FreeCString(ctx, dir);
    JS_FreeValue(ctx, value);

    return ret;
}

/* Only for a file that isn't loaded: afterwards, its imports have to mean the same modules. */
static void tjs__set_module_dir(JSContext *ctx, const char *name, const char *dir) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    JSAtom atom = JS_NewAtom(ctx, name);

    if (dir) {
        JS_SetProperty(ctx, qrt->module_dirs, atom, JS_NewString(ctx, dir));
    } else {
        /* It can have one from an import that failed. */
        JS_DeleteProperty(ctx, qrt->module_dirs, atom, 0);
    }
    JS_FreeAtom(ctx, atom);
}

static char *tjs__join_name(JSContext *ctx, const char *dir, const char *name) {
    size_t size = strlen(dir) + 1 + strlen(name) + 1;
    char *path = js_malloc(ctx, size);

    if (path) {
        snprintf(path, size, "%s%s%s", dir, TJS__PATHSEP_STR, name);
        tjs__normalize_module_name(path);
    }

    return path;
}

/* Compiled code keeps the name that compile() was given, because its bytecode can run on another
 * machine. A file that it imports knows it by the real path of its directory, though. Returns
 * false if nothing has changed. */
static bool tjs__add_compiled_name(JSContext *ctx, const char *name) {
    if (tjs__has_scheme(name)) {
        return false;
    }

    char *known = tjs__known_module_name(ctx, name);
    if (known) {
        js_free(ctx, known);
        return false;
    }
    tjs__set_module_name(ctx, name, name);

    char *real = tjs__real_path_to_name(tjs__realpath_dirs(name), name);
    if (real) {
        known = tjs__known_module_name(ctx, real);
        if (!known) {
            tjs__set_module_name(ctx, real, name);
        }
        js_free(ctx, known);
    }
    tjs__free(real);

    return true;
}

/* `obj` is what compile() or deserialize() returns, which can be an exception. */
void tjs__add_compiled_module(JSContext *ctx, JSValueConst obj) {
    if (JS_VALUE_GET_TAG(obj) != JS_TAG_MODULE) {
        return;
    }

    JSAtom atom = JS_GetModuleName(ctx, JS_VALUE_GET_PTR(obj));
    const char *name = JS_AtomToCString(ctx, atom);
    if (name) {
        tjs__add_compiled_name(ctx, name);
    }
    JS_FreeCString(ctx, name);
    JS_FreeAtom(ctx, atom);
}

/* QuickJS keeps names as JS strings. */
static bool tjs__can_be_module_name(JSContext *ctx, const char *path) {
    JSValue value = JS_NewString(ctx, path);
    const char *str = JS_ToCString(ctx, value);
    bool ret = str && strcmp(str, path) == 0;

    JS_FreeCString(ctx, str);
    JS_FreeValue(ctx, value);

    return ret;
}

/* The relative name of the compiled code that a path means for code that sees such names from
 * `dir`, or NULL. */
static char *tjs__compiled_name(JSContext *ctx, const char *path, const char *dir) {
    char *relative = tjs__relative_path(tjs__strdup(path), dir);
    char *known = relative ? tjs__known_module_name(ctx, relative) : NULL;
    tjs__free(relative);

    /* Files have absolute names. */
    if (known && tjs__path_root_len(known) > 0) {
        js_free(ctx, known);
        return NULL;
    }

    return known;
}

/* The name of the module that an absolute path stands for, whether it is known or not, or NULL if
 * there is none. */
static char *tjs__find_real_module(JSContext *ctx, const char *path, const char *dir) {
    char *real = tjs__realpath(path);
    bool is_file = real != NULL;
    if (!is_file) {
        real = tjs__realpath_dirs(path);
    }
    if (!real || !tjs__can_be_module_name(ctx, real)) {
        tjs__free(real);
        return NULL;
    }

    /* Compiled code needs no file. */
    char *ret = dir ? tjs__compiled_name(ctx, real, dir) : NULL;
    if (!ret) {
        ret = tjs__known_module_name(ctx, real);
    }
    if (!ret && is_file) {
        ret = js_strdup(ctx, real);
        tjs__set_module_name(ctx, real, real);
    }
    if (ret && tjs__path_root_len(ret) > 0) {
        if (strcmp(ret, path) != 0) {
            tjs__set_module_name(ctx, path, ret);
        }
        if (!JS_HasModule(ctx, ret)) {
            tjs__set_module_dir(ctx, ret, dir);
        }
    }
    tjs__free(real);

    return ret;
}

/* The name of the module that an import of an absolute path means, or NULL if there is none. `dir`
 * is given if the import can mean compiled code that has a relative name, which starts there. */
static char *tjs__find_module(JSContext *ctx, const char *base_name, const char *path, const char *dir) {
    char *relative = dir ? tjs__relative_path(tjs__strdup(path), dir) : NULL;
    const char *name = relative ? relative : path;
    char *known = tjs__known_module_name(ctx, name);

    /* The file may be or import the importer, which tjs__add_compiled_module() only gets to know
     * once its imports are loaded. */
    if (!known && base_name && tjs__add_compiled_name(ctx, base_name)) {
        known = tjs__known_module_name(ctx, name);
    }
    if (known && (!relative || tjs__path_root_len(known) == 0)) {
        tjs__free(relative);
        return known;
    }

    char *ret = relative ? tjs__known_module_name(ctx, path) : NULL;
    if (!ret) {
        ret = tjs__find_real_module(ctx, path, dir);
    }
    if (ret && relative && !known && tjs__path_root_len(ret) > 0) {
        /* The name stays with the file, even if compile() is given it later. */
        tjs__set_module_name(ctx, relative, ret);
    }
    js_free(ctx, known);
    tjs__free(relative);

    return ret;
}

/* The same for a relative path that starts from the current directory. An import has to give the
 * same module again after that has changed. */
static char *tjs__find_module_in_cwd(JSContext *ctx, const char *base_name, const char *name) {
    /* A runtime starts with an absolute path. */
    CHECK_NOT_NULL(base_name);

    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    size_t size = 20 + 1 + strlen(base_name) + strlen(name) + 1;
    char *key = js_malloc(ctx, size);
    if (!key) {
        return NULL;
    }
    snprintf(key, size, "%zu:%s%s", strlen(base_name), base_name, name);

    char *ret = tjs__loaded_module_name(ctx, qrt->module_imports, key);
    if (!ret) {
        char *cwd = tjs__realpath(".");
        char *path = cwd ? tjs__join_name(ctx, cwd, name) : NULL;
        ret = path ? tjs__find_module(ctx, base_name, path, cwd) : tjs__known_module_name(ctx, name);
        if (ret) {
            JS_SetPropertyStr(ctx, qrt->module_imports, key, JS_NewString(ctx, ret));
        }
        js_free(ctx, path);
        tjs__free(cwd);
    }
    js_free(ctx, key);

    return ret;
}

/* As in Node.js, the name of a file is its real path: it is the same module through every
 * symbolic link, and its relative imports start from the directory it is really in. Takes a
 * js_malloc'd name that is normalized, and returns it or another one. `base_name` is NULL for the
 * module that a runtime starts with.
 *
 * A relative name starts from `dir`, or from the current directory if that is NULL. With an
 * absolute name, `dir` is only given if the importer may mean compiled code that has a relative
 * name: see tjs__module_dir(). */
char *tjs__resolve_module_links(JSContext *ctx, const char *base_name, char *name, const char *dir) {
    size_t len = strlen(name);

    /* once.js/ must not load once.js, but not every realpath() refuses it. */
    if (len == 0 || name[len - 1] == TJS__PATHSEP || tjs__has_scheme(name)) {
        return name;
    }

    char *ret;
    if (tjs__path_root_len(name) == 0 && !dir) {
        ret = tjs__find_module_in_cwd(ctx, base_name, name);
    } else {
        if (tjs__path_root_len(name) == 0) {
            char *path = tjs__join_name(ctx, dir, name);
            js_free(ctx, name);
            if (!path) {
                return NULL;
            }
            name = path;
        }
        ret = tjs__find_module(ctx, base_name, name, dir);
    }

    /* Without a module, the loader throws the error. */
    if (!ret) {
        return name;
    }
    js_free(ctx, name);

    return ret;
}

JSValue tjs__real_module_name(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *name = JS_ToCString(ctx, argv[0]);
    if (!name) {
        return JS_EXCEPTION;
    }

    char *real = NULL;
    if (*name && !tjs__has_scheme(name)) {
        real = tjs__real_path_to_name(tjs__realpath_or_dirs(name), name);
    }

    JSValue ret = JS_NewString(ctx, real ? real : name);
    tjs__free(real);
    JS_FreeCString(ctx, name);

    return ret;
}

bool tjs__is_file_url(const char *s) {
    return strncasecmp(s, "file://", 7) == 0;
}

static int tjs__hexval(char c) {
    if (c >= '0' && c <= '9') {
        return c - '0';
    }
    if (c >= 'a' && c <= 'f') {
        return c - 'a' + 10;
    }
    if (c >= 'A' && c <= 'F') {
        return c - 'A' + 10;
    }
    return -1;
}

#if defined(_WIN32)
static bool tjs__is_drive_letter(const char *p) {
    return ((p[0] >= 'A' && p[0] <= 'Z') || (p[0] >= 'a' && p[0] <= 'z')) && p[1] == ':' &&
           (p[2] == '\0' || p[2] == '/' || p[2] == '\\');
}
#endif

char *tjs__file_url_to_path(JSContext *ctx, const char *url) {
    const char *path, *end;
    char *out, *q;

    CHECK(tjs__is_file_url(url));

    path = url + 7;
#if defined(_WIN32)
    /* `file://${path}` gives file://C:\x\y.js on Windows, which has no host. */
    if (!tjs__is_drive_letter(path))
#endif
    {
        const char *host = path;
        size_t host_len = strcspn(host, "/?#");
        if (host_len != 0 && !(host_len == 9 && strncasecmp(host, "localhost", 9) == 0)) {
            JS_ThrowTypeError(ctx, "unsupported file URL host in '%s'", url);
            return NULL;
        }
        path = host + host_len;
    }

    end = path + strcspn(path, "?#");
    if (end == path) {
        JS_ThrowTypeError(ctx, "invalid file URL '%s'", url);
        return NULL;
    }

    out = js_malloc(ctx, end - path + 1);
    if (!out) {
        return NULL;
    }

    for (q = out; path < end; path++) {
        char c = *path;
        if (c == '%') {
            int hi = tjs__hexval(path[1]);
            int lo = hi < 0 ? -1 : tjs__hexval(path[2]);
            if (lo < 0 || (hi == 0 && lo == 0)) {
                js_free(ctx, out);
                JS_ThrowTypeError(ctx, "invalid file URL '%s'", url);
                return NULL;
            }
            c = (char) ((hi << 4) | lo);
            path += 2;
        }
        *q++ = c;
    }
    *q = '\0';

#if defined(_WIN32)
    if (out[0] == '/' && tjs__is_drive_letter(out + 1)) {
        memmove(out, out + 1, strlen(out));
    }
#endif
    tjs__normalize_module_name(out);

    return out;
}

static char *tjs__http_module_name(JSContext *ctx, const char *url, const char *base) {
    char *normalized = tjs__http_url_normalize(url, base);
    if (!normalized) {
        JS_ThrowTypeError(ctx, "invalid module URL '%s'", url);
        return NULL;
    }

    char *ret = js_strdup(ctx, normalized);
    tjs__free(normalized);

    return ret;
}

/* The name of a module whose specifier is not relative. QuickJS caches modules by it,
 * so all specifiers of a module have to become the same one: file: URLs become native
 * paths, neko:x becomes tjs:x, and all but the names of builtin modules are normalized. */
static char *tjs__module_name(JSContext *ctx, const char *name) {
    static const char neko_prefix[] = "neko:";
    char *ret;

    if (tjs__is_file_url(name)) {
        return tjs__file_url_to_path(ctx, name);
    }

    if (tjs__is_http_url(name)) {
        return tjs__http_module_name(ctx, name, NULL);
    }

    if (strncmp(neko_prefix, name, strlen(neko_prefix)) == 0) {
        const char *builtin = tjs__find_public_builtin(name + strlen(neko_prefix));
        if (builtin) {
            name = builtin;
        }
    }

    ret = js_strdup(ctx, name);
    if (ret && strncmp(ret, "tjs:", 4) != 0 && strncmp(ret, neko_prefix, strlen(neko_prefix)) != 0) {
        tjs__normalize_module_name(ret);
    }

    return ret;
}

bool tjs__is_builtin_module(const char *name) {
    return strncmp(name, "tjs:", 4) == 0;
}

static bool tjs__is_internal_module(const char *name) {
    return strncmp(name, "tjs:internal/", 13) == 0;
}

static void tjs__throw_internal_module(JSContext *ctx, const char *name) {
    JS_ThrowReferenceError(ctx, "module '%s' is not exposed to user code", name);
}

/* Sets `is_mapped` if the name comes from the import map. */
static char *tjs__resolve_module(JSContext *ctx,
                                 const char *base_name,
                                 const char *name,
                                 void *opaque,
                                 bool *is_mapped) {
    bool from_builtin = tjs__is_builtin_module(base_name);
    char *filename, *p;

    /* Modules under the tjs:internal/ namespace are only importable from
     * other tjs: modules (the bundled polyfills/bootstrap/run-main/
     * run-repl/worker-bootstrap bundles, the stdlib tjs: modules, and the
     * synthesized internal modules — all of which carry a 'tjs:' module
     * name). User code must never get such a name: compile() refuses it, a
     * file that is run goes by its absolute path, and QuickJS never takes a
     * builtin module for the caller of eval() (JS_SetBuiltinModuleFunc). */
    if (tjs__is_internal_module(name)) {
        if (!from_builtin) {
            tjs__throw_internal_module(ctx, name);
            return NULL;
        }
        return js_strdup(ctx, name);
    }

    if (name[0] != '.') {
        /* Check import map resolver before passing bare specifiers through. The map is for user
         * code. Builtin modules import each other, and one that fails to load aborts the process.
         * They also import the files given to --preload and 'neko serve', by absolute path. */
        TJSRuntime *qrt = opaque;
        if (!from_builtin && qrt && JS_IsFunction(ctx, qrt->builtins.import_map_resolver)) {
            JSValue args[2] = { JS_NewString(ctx, name), JS_NewString(ctx, base_name) };
            JSValue result = JS_Call(ctx, qrt->builtins.import_map_resolver, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, args[0]);
            JS_FreeValue(ctx, args[1]);
            if (JS_IsException(result)) {
                return NULL;
            }
            if (JS_IsString(result)) {
                const char *resolved = tjs_to_cstring_without_nul(ctx, result, "module specifier");
                JS_FreeValue(ctx, result);
                if (!resolved) {
                    return NULL;
                }
                if (tjs__is_internal_module(resolved)) {
                    tjs__throw_internal_module(ctx, resolved);
                    JS_FreeCString(ctx, resolved);
                    return NULL;
                }
                *is_mapped = true;
                char *ret = tjs__module_name(ctx, resolved);
                JS_FreeCString(ctx, resolved);
                return ret;
            }
            if (JS_IsNull(result)) {
                JS_FreeValue(ctx, result);
                JS_ThrowReferenceError(ctx, "import of '%s' was blocked by import map", name);
                return NULL;
            }
            JS_FreeValue(ctx, result);
        }
        /* In a module that came over HTTP, /x.js is on its server, and //host/x.js on another. */
        if (name[0] == '/' && tjs__is_http_url(base_name)) {
            return tjs__http_module_name(ctx, name, base_name);
        }
        return tjs__module_name(ctx, name);
    }

    if (tjs__is_http_url(base_name)) {
        return tjs__http_module_name(ctx, name, base_name);
    }

    int filename_size = strlen(base_name) + strlen(name) + 1;
    filename = js_malloc(ctx, filename_size);
    if (!filename) {
        return NULL;
    }
    tjs__pstrcpy(filename, filename_size, base_name);

    size_t url_root_len = 0;
    if (tjs__has_scheme(filename)) {
        filename[strcspn(filename, "?#")] = '\0';
        url_root_len = tjs__url_root_len(filename);
        p = strrchr(filename, '/');
    } else {
        /* The importer can have posix separators on Windows too, e.g. in a name given to compile(). */
        tjs__normalize_pathsep(filename);
        p = strrchr(filename, TJS__PATHSEP);
    }
    *(p ? p + 1 : filename) = '\0';
    tjs__pstrcat(filename, filename_size, name);

    if (url_root_len > 0) {
        /* In app://./y.js, which comes from app://x.js, the '.' would look like the host. */
        tjs__remove_dot_segments(filename, url_root_len, true);
    } else {
        tjs__normalize_module_name(filename);
    }

    return filename;
}

/* The current directory, or NULL if paths in it can't be names of modules. Free the result with
 * tjs__free(). */
char *tjs__current_module_dir(JSContext *ctx) {
    char *dir = tjs__realpath(".");

    if (dir && !tjs__can_be_module_name(ctx, dir)) {
        tjs__free(dir);
        return NULL;
    }

    return dir;
}

/* As in Node.js, the imports of code that has no file start from the directory that was current
 * when this was called, even if the program changes it before they run. */
JSValue tjs__capture_eval_dir(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    tjs__free(qrt->eval_dir);
    qrt->eval_dir = tjs__current_module_dir(ctx);

    return JS_UNDEFINED;
}

/* The names of code that has no file: of evalScript(), and of eval() and new Function() if no module
 * called them. The code from stdin goes through eval(). */
static bool tjs__is_eval_name(const char *name) {
    return strcmp(name, "<evalScript>") == 0 || strcmp(name, "<input>") == 0;
}

char *tjs_module_normalizer(JSContext *ctx, const char *base_name, const char *name, void *opaque) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    bool is_mapped = false;
    char *ret = tjs__resolve_module(ctx, base_name, name, opaque, &is_mapped);

    if (ret && tjs__http_url_is_downgrade(base_name, ret)) {
        JS_ThrowReferenceError(ctx,
                               "could not load '%s': the module that imports it, '%s', was loaded over https:",
                               ret,
                               base_name);
        js_free(ctx, ret);
        return NULL;
    }

    if (!ret) {
        return NULL;
    }

    char *dir = NULL;
    if (tjs__path_root_len(ret) > 0) {
        /* An absolute path always means the file, even if compiled code has its name. */
        dir = name[0] == '.' ? tjs__module_dir(ctx, base_name) : NULL;
    } else if (is_mapped) {
        dir = qrt->import_map_dir ? js_strdup(ctx, qrt->import_map_dir) : NULL;
    } else if (tjs__is_eval_name(base_name)) {
        dir = qrt->eval_dir ? js_strdup(ctx, qrt->eval_dir) : NULL;
    }

    ret = tjs__resolve_module_links(ctx, base_name, ret, dir);
    js_free(ctx, dir);

    return ret;
}

#undef TJS__PATHSEP
#undef TJS__PATHSEP_STR
#undef TJS__PATHSEP_POSIX
