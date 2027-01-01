/*
 * txiki.js
 *
 * Copyright (c) 2023-present Saúl Ibarra Corretgé <s@saghul.net>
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

#include "list.h"
#include "private.h"

#include <sqlite3.h>


typedef struct {
    sqlite3 *handle;
    struct list_head stmts; /* TJSSqlite3Stmt.link */
} TJSSqlite3Handle;

typedef struct {
    sqlite3_stmt *stmt;    /* NULL once finalized. */
    struct list_head link; /* Only valid until then. */
    bool read_big_ints;
} TJSSqlite3Stmt;

static void tjs__stmt_finalize(TJSSqlite3Stmt *h) {
    if (!h->stmt) {
        return;
    }

    sqlite3_finalize(h->stmt);
    h->stmt = NULL;
    list_del(&h->link);
}

static void tjs_sqlite3_finalizer(JSRuntime *rt, JSValue val) {
    TJSSqlite3Handle *h = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_SQLITE3));
    if (!h) {
        return;
    }

    /* A statement can outlive the Database it came from. SQLite closes the connection after the last one. */
    struct list_head *el, *el1;
    list_for_each_safe(el, el1, &h->stmts) {
        init_list_head(el);
    }

    if (h->handle) {
        if (sqlite3_is_interrupted(h->handle)) {
            /* Only a new statement clears that, and SQLite would leave the WAL file behind otherwise. */
            sqlite3_stmt *stmt;
            sqlite3_prepare_v2(h->handle, "", -1, &stmt, NULL);
        }
        sqlite3_close_v2(h->handle);
    }
    js_free_rt(rt, h);
}

static JSClassDef tjs_sqlite3_class = {
    "Handle",
    .finalizer = tjs_sqlite3_finalizer,
};

static JSValue tjs_new_sqlite3(JSContext *ctx, sqlite3 *handle) {
    TJSSqlite3Handle *h;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_SQLITE3));
    if (JS_IsException(obj)) {
        return obj;
    }

    h = js_mallocz(ctx, sizeof(*h));
    if (!h) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    h->handle = handle;
    init_list_head(&h->stmts);

    JS_SetOpaque(obj, h);
    return obj;
}

static TJSSqlite3Handle *tjs_sqlite3_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_SQLITE3));
}

static void tjs_sqlite3_stmt_finalizer(JSRuntime *rt, JSValue val) {
    TJSSqlite3Stmt *h = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_SQLITE3_STMT));
    if (!h) {
        return;
    }
    tjs__stmt_finalize(h);
    js_free_rt(rt, h);
}

static JSClassDef tjs_sqlite3_stmt_class = {
    "Statement",
    .finalizer = tjs_sqlite3_stmt_finalizer,
};

static JSValue tjs_new_sqlite3_stmt(JSContext *ctx, TJSSqlite3Handle *db, sqlite3_stmt *stmt, bool read_big_ints) {
    TJSSqlite3Stmt *h;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_SQLITE3_STMT));
    if (JS_IsException(obj)) {
        return obj;
    }

    h = js_mallocz(ctx, sizeof(*h));
    if (!h) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    h->stmt = stmt;
    h->read_big_ints = read_big_ints;
    /* There is none when the SQL is empty. */
    if (stmt) {
        list_add_tail(&h->link, &db->stmts);
    }

    JS_SetOpaque(obj, h);
    return obj;
}

static TJSSqlite3Stmt *tjs_sqlite3_stmt_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_SQLITE3_STMT));
}

JSValue tjs_throw_sqlite3_errno(JSContext *ctx, int err) {
    JSValue obj;
    obj = JS_NewError(ctx);
    JS_DefinePropertyValueStr(ctx,
                              obj,
                              "message",
                              JS_NewString(ctx, sqlite3_errstr(err)),
                              JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
    JS_DefinePropertyValueStr(ctx, obj, "errno", JS_NewInt32(ctx, err), JS_PROP_WRITABLE | JS_PROP_CONFIGURABLE);
    if (JS_IsException(obj)) {
        obj = JS_NULL;
    }
    return JS_Throw(ctx, obj);
}

/* An interrupt only stops the statement that is running, because SQLite clears it when one starts. terminate() may have
 * returned by then, if the connection had to wait for a lock. So these two stop what an interrupt doesn't reach.
 *
 * SQLite asks the first one whenever it prepares a statement, which sqlite3_step() does again after the schema has
 * changed. */
static int tjs__sqlite3_authorizer(void *arg,
                                   int action,
                                   const char *arg1,
                                   const char *arg2,
                                   const char *db_name,
                                   const char *trigger_or_view) {
    TJSRuntime *qrt = arg;
    return atomic_load(&qrt->terminating) ? SQLITE_DENY : SQLITE_OK;
}

/* SQLite calls this when it has all locks for a commit, which it turns into a rollback if this doesn't return 0. */
static int tjs__sqlite3_commit_hook(void *arg) {
    TJSRuntime *qrt = arg;
    return atomic_load(&qrt->terminating);
}

static JSValue tjs_sqlite3_open(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *db_name = tjs_to_cstring_without_nul(ctx, argv[0], "path");

    if (!db_name) {
        return JS_EXCEPTION;
    }

    int flags;
    if (JS_ToInt32(ctx, &flags, argv[1])) {
        JS_FreeCString(ctx, db_name);
        return JS_EXCEPTION;
    }

    sqlite3 *handle = NULL;
    int r = sqlite3_open_v2(db_name, &handle, flags, NULL);

    JS_FreeCString(ctx, db_name);

    if (r != SQLITE_OK) {
        /* There is a handle even when opening fails, except when out of memory. */
        sqlite3_close_v2(handle);
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    // Enable sqlite extensions (but only via C calls)
    r = sqlite3_db_config(handle, SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION, 1, NULL);
    if (r != SQLITE_OK) {
        sqlite3_close_v2(handle);
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    TJSRuntime *qrt = TJS_GetRuntime(ctx);
    if (qrt->is_worker) {
        sqlite3_set_authorizer(handle, tjs__sqlite3_authorizer, qrt);
        sqlite3_commit_hook(handle, tjs__sqlite3_commit_hook, qrt);
    }

    JSValue obj = tjs_new_sqlite3(ctx, handle);
    if (JS_IsException(obj)) {
        sqlite3_close_v2(handle);
    }

    return obj;
}

static JSValue tjs_sqlite3_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Handle *h = tjs_sqlite3_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    if (!h->handle) {
        return JS_UNDEFINED;
    }

    /* While there are statements, the connection stays open and they can still write to it. */
    while (!list_empty(&h->stmts)) {
        tjs__stmt_finalize(list_entry(h->stmts.next, TJSSqlite3Stmt, link));
    }

    int r = sqlite3_close_v2(h->handle);
    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    h->handle = NULL;

    return JS_UNDEFINED;
}

static JSValue tjs_sqlite3_load_extension(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Handle *h = tjs_sqlite3_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    const char *zFile = tjs_to_cstring_without_nul(ctx, argv[1], "path");
    if (!zFile) {
        return JS_EXCEPTION;
    }

    const char *zProc = NULL;
    if (!JS_IsUndefined(argv[2])) {
        zProc = tjs_to_cstring_without_nul(ctx, argv[2], "entrypoint");
        if (!zProc) {
            JS_FreeCString(ctx, zFile);
            return JS_EXCEPTION;
        }
    }

    /* Converting the arguments can run code that closes the database. */
    if (!h->handle) {
        JS_FreeCString(ctx, zFile);
        JS_FreeCString(ctx, zProc);
        return JS_ThrowPlainError(ctx, "Invalid DB");
    }

    // zProc can be 0, it means "sqlite, do your best to quess it"

    int r = sqlite3_load_extension(h->handle, zFile, zProc, NULL);

    JS_FreeCString(ctx, zFile);
    if (zProc) {
        JS_FreeCString(ctx, zProc);
    }

    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

/* sqlite3_exec(), but it doesn't start a statement if this worker was terminated while SQLite waited for a lock to
 * prepare it. For some, such as PRAGMA integrity_check, it asks the authorizer only before that. */
static int tjs__sqlite3_exec(TJSRuntime *qrt, sqlite3 *db, const char *sql) {
    int r = SQLITE_OK;

    while (r == SQLITE_OK && *sql) {
        sqlite3_stmt *stmt = NULL;
        r = sqlite3_prepare_v2(db, sql, -1, &stmt, &sql);
        /* There is none for a comment or white space. */
        if (stmt) {
            while (!atomic_load(&qrt->terminating) && sqlite3_step(stmt) == SQLITE_ROW) {
            }
            r = sqlite3_finalize(stmt);
        }
    }

    return r;
}

static JSValue tjs_sqlite3_exec(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Handle *h = tjs_sqlite3_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    const char *sql = JS_ToCString(ctx, argv[1]);

    if (!sql) {
        return JS_EXCEPTION;
    }

    if (!tjs__begin_c_call(ctx, h->handle)) {
        JS_FreeCString(ctx, sql);
        return JS_EXCEPTION;
    }

    int r = tjs__sqlite3_exec(TJS_GetRuntime(ctx), h->handle, sql);

    JS_FreeCString(ctx, sql);

    if (!tjs__end_c_call(ctx)) {
        return JS_EXCEPTION;
    }

    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static JSValue tjs_sqlite3_prepare(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Handle *h = tjs_sqlite3_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    const char *sql = JS_ToCString(ctx, argv[1]);

    if (!sql) {
        return JS_EXCEPTION;
    }

    if (!tjs__begin_c_call(ctx, h->handle)) {
        JS_FreeCString(ctx, sql);
        return JS_EXCEPTION;
    }

    sqlite3_stmt *stmt = NULL;
    int r = sqlite3_prepare_v2(h->handle, sql, -1, &stmt, NULL);

    JS_FreeCString(ctx, sql);

    if (!tjs__end_c_call(ctx)) {
        sqlite3_finalize(stmt);
        return JS_EXCEPTION;
    }

    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    JSValue obj = tjs_new_sqlite3_stmt(ctx, h, stmt, JS_ToBool(ctx, argv[2]));
    if (JS_IsException(obj)) {
        sqlite3_finalize(stmt);
    }

    return obj;
}

static JSValue tjs_sqlite3_in_transaction(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Handle *h = tjs_sqlite3_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, !sqlite3_get_autocommit(h->handle));
}

static JSValue tjs_sqlite3_stmt_finalize(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Stmt *h = tjs_sqlite3_stmt_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    tjs__stmt_finalize(h);

    return JS_UNDEFINED;
}

static JSValue tjs_sqlite3_stmt_expand(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Stmt *h = tjs_sqlite3_stmt_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    if (!h->stmt) {
        return JS_NewString(ctx, "");
    }

    char *sql = sqlite3_expanded_sql(h->stmt);
    if (sql == NULL) {
        return JS_ThrowOutOfMemory(ctx);
    }

    JSValue ret = JS_NewString(ctx, sql);
    sqlite3_free(sql);

    return ret;
}

static JSValue tjs_sqlite3_stmt_set_read_big_ints(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Stmt *h = tjs_sqlite3_stmt_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    if (!h->stmt) {
        return JS_ThrowPlainError(ctx, "Statement has been finalized");
    }

    h->read_big_ints = JS_ToBool(ctx, argv[1]);

    return JS_UNDEFINED;
}

static JSValue tjs__read_integer(JSContext *ctx, TJSSqlite3Stmt *h, int column) {
    const int64_t max_safe_integer = (INT64_C(1) << 53) - 1;
    int64_t value = sqlite3_column_int64(h->stmt, column);

    if (h->read_big_ints) {
        return JS_NewBigInt64(ctx, value);
    }

    if (value > max_safe_integer || value < -max_safe_integer) {
        return JS_ThrowRangeError(ctx, "Value is too large to be represented as a JavaScript number: %" PRId64, value);
    }

    return JS_NewInt64(ctx, value);
}

static JSValue tjs__stmt2obj(JSContext *ctx, TJSSqlite3Stmt *h) {
    JSValue obj = JS_NewObjectProto(ctx, JS_NULL);
    if (JS_IsException(obj)) {
        return obj;
    }

    int count = sqlite3_column_count(h->stmt);

    for (int i = 0; i < count; i++) {
        const char *name = sqlite3_column_name(h->stmt, i);
        JSValue value;

        switch (sqlite3_column_type(h->stmt, i)) {
            case SQLITE_INTEGER: {
                value = tjs__read_integer(ctx, h, i);
                break;
            }
            case SQLITE_FLOAT: {
                value = JS_NewFloat64(ctx, sqlite3_column_double(h->stmt, i));
                break;
            }
            case SQLITE3_TEXT: {
                const char *text = (const char *) sqlite3_column_text(h->stmt, i);
                value = text ? JS_NewStringLen(ctx, text, sqlite3_column_bytes(h->stmt, i)) : JS_ThrowOutOfMemory(ctx);
                break;
            }
            case SQLITE_BLOB: {
                value = JS_NewUint8ArrayCopy(ctx,
                                             (uint8_t *) sqlite3_column_blob(h->stmt, i),
                                             sqlite3_column_bytes(h->stmt, i));
                break;
            }
            default: {
                value = JS_NULL;
                break;
            }
        }

        if (JS_IsException(value) || JS_DefinePropertyValueStr(ctx, obj, name, value, JS_PROP_C_W_E) < 0) {
            JS_FreeValue(ctx, obj);
            return JS_EXCEPTION;
        }
    }

    return obj;
}

/* The engine has no C function that gives access to the bytes of a DataView. */
static JSValue tjs__dataview_to_uint8array(JSContext *ctx, JSValue v) {
    JSValue args[] = {
        JS_GetPropertyStr(ctx, v, "buffer"),
        JS_GetPropertyStr(ctx, v, "byteOffset"),
        JS_GetPropertyStr(ctx, v, "byteLength"),
    };
    JSValue array = JS_EXCEPTION;

    if (!JS_IsException(args[0]) && !JS_IsException(args[1]) && !JS_IsException(args[2])) {
        array = JS_NewTypedArray(ctx, countof(args), args, JS_TYPED_ARRAY_UINT8);
    }

    for (int i = 0; i < countof(args); i++) {
        JS_FreeValue(ctx, args[i]);
    }

    return array;
}

static JSValue tjs__sqlite3_bind_param(JSContext *ctx, TJSSqlite3Stmt *h, int idx, JSValue v);

static JSValue tjs__sqlite3_bind_object(JSContext *ctx, TJSSqlite3Stmt *h, int idx, JSValue v) {
    if (JS_IsDataView(v)) {
        JSValue array = tjs__dataview_to_uint8array(ctx, v);
        if (JS_IsException(array)) {
            return array;
        }
        JSValue ret = tjs__sqlite3_bind_param(ctx, h, idx, array);
        JS_FreeValue(ctx, array);
        return ret;
    }

    bool is_view = JS_GetTypedArrayType(v) >= 0;
    size_t offset = 0;
    size_t len = 0;
    size_t size;
    JSValue buffer = is_view ? JS_GetTypedArrayBuffer(ctx, v, &offset, &len, NULL) : JS_DupValue(ctx, v);
    if (JS_IsException(buffer)) {
        return buffer;
    }

    const uint8_t *data = JS_GetArrayBuffer(ctx, &size, buffer);
    JS_FreeValue(ctx, buffer);
    if (JS_HasException(ctx)) {
        if (is_view || JS_IsArrayBuffer(v)) {
            return JS_EXCEPTION;
        }
        return JS_ThrowTypeError(ctx, "Invalid bound parameter type at position %d", idx);
    }

    if (!is_view) {
        len = size;
    }

    /* An empty buffer may have no memory, and a NULL pointer would bind NULL. */
    int r = len == 0 ? sqlite3_bind_zeroblob(h->stmt, idx, 0)
                     : sqlite3_bind_blob64(h->stmt, idx, data + offset, len, SQLITE_TRANSIENT);
    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static JSValue tjs__sqlite3_bind_param(JSContext *ctx, TJSSqlite3Stmt *h, int idx, JSValue v) {
    sqlite3_stmt *stmt = h->stmt;
    int r;

    /* Reading the value may have run a getter that finalized the statement. */
    if (!stmt) {
        return JS_ThrowPlainError(ctx, "Statement has been finalized");
    }

#define CHECK_VALUE(ret, i)                                                                                            \
    if (ret == -1) {                                                                                                   \
        return JS_ThrowTypeError(ctx, "Failed to convert type at position %d", idx);                                   \
    }

#define CHECK_RET(ret)                                                                                                 \
    if (r != SQLITE_OK) {                                                                                              \
        return tjs_throw_sqlite3_errno(ctx, ret);                                                                      \
    }

    switch (JS_VALUE_GET_NORM_TAG(v)) {
        case JS_TAG_SHORT_BIG_INT:
        case JS_TAG_BIG_INT: {
            int64_t x;
            r = JS_ToBigInt64(ctx, &x, v);
            CHECK_VALUE(r, idx);
            /* The conversion wraps around when the value doesn't fit. */
            JSValue converted = JS_NewBigInt64(ctx, x);
            if (JS_IsException(converted)) {
                return JS_EXCEPTION;
            }
            bool fits = JS_IsStrictEqual(ctx, converted, v);
            JS_FreeValue(ctx, converted);
            if (!fits) {
                return JS_ThrowTypeError(ctx, "BigInt value is too large to bind at position %d", idx);
            }
            r = sqlite3_bind_int64(stmt, idx, x);
            CHECK_RET(r);
            break;
        }
        case JS_TAG_STRING: {
            size_t len;
            const char *x = JS_ToCStringLen(ctx, &len, v);
            if (!x) {
                return JS_EXCEPTION;
            }
            r = sqlite3_bind_text(stmt, idx, x, len, SQLITE_TRANSIENT);
            JS_FreeCString(ctx, x);
            CHECK_RET(r);
            break;
        }
        case JS_TAG_OBJECT:
            return tjs__sqlite3_bind_object(ctx, h, idx, v);
        case JS_TAG_INT: {
            int64_t x;
            r = JS_ToInt64(ctx, &x, v);
            CHECK_VALUE(r, idx);
            if (x < INT_MIN || x > INT_MAX) {
                r = sqlite3_bind_int64(stmt, idx, x);
            } else {
                r = sqlite3_bind_int(stmt, idx, x);
            }
            CHECK_RET(r);
            break;
        }
        case JS_TAG_BOOL: {
            r = JS_ToBool(ctx, v);
            CHECK_VALUE(r, idx);
            r = sqlite3_bind_int(stmt, idx, r);
            CHECK_RET(r);
            break;
        }
        case JS_TAG_NULL: {
            r = sqlite3_bind_null(stmt, idx);
            CHECK_RET(r);
            break;
        }
        case JS_TAG_FLOAT64: {
            double x;
            r = JS_ToFloat64(ctx, &x, v);
            CHECK_VALUE(r, idx);
            r = sqlite3_bind_double(stmt, idx, x);
            CHECK_RET(r);
            break;
        }
        default:
            return JS_ThrowTypeError(ctx, "Invalid bound parameter type at position %d", idx);
    }

    return JS_UNDEFINED;

#undef CHECK_VALUE
#undef CHECK_RET
}

static JSValue tjs__sqlite3_bind_params(JSContext *ctx, TJSSqlite3Stmt *h, JSValue params) {
    sqlite3_clear_bindings(h->stmt);

    if (JS_IsArray(params)) {
        JSValue js_length = JS_GetPropertyStr(ctx, params, "length");
        uint64_t len;
        if (JS_ToIndex(ctx, &len, js_length)) {
            JS_FreeValue(ctx, js_length);
            return JS_EXCEPTION;
        }
        JS_FreeValue(ctx, js_length);
        for (int i = 0; i < len; i++) {
            JSValue v = JS_GetPropertyUint32(ctx, params, i);
            if (JS_IsException(v)) {
                return v;
            }
            bool is_exception = JS_IsException(tjs__sqlite3_bind_param(ctx, h, i + 1, v));
            JS_FreeValue(ctx, v);
            if (is_exception) {
                return JS_EXCEPTION;
            }
        }
    } else if (JS_IsObject(params)) {
        JSPropertyEnum *ptab;
        uint32_t plen;
        if (JS_GetOwnPropertyNames(ctx, &ptab, &plen, params, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY)) {
            return JS_EXCEPTION;
        }
        for (int i = 0; i < plen; i++) {
            JSAtom patom = ptab[i].atom;
            const char *key = JS_AtomToCString(ctx, patom);
            int idx = sqlite3_bind_parameter_index(h->stmt, key);
            JSValue prop = JS_GetProperty(ctx, params, patom);
            if (JS_IsException(prop)) {
                JS_FreeCString(ctx, key);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return JS_EXCEPTION;
            }
            if (idx == 0 || JS_IsException(tjs__sqlite3_bind_param(ctx, h, idx, prop))) {
                if (idx == 0) {
                    JS_ThrowReferenceError(ctx, "Could not find parameter '%s'", key);
                }
                JS_FreeValue(ctx, prop);
                JS_FreeCString(ctx, key);
                JS_FreePropertyEnum(ctx, ptab, plen);
                return JS_EXCEPTION;
            }
            JS_FreeValue(ctx, prop);
            JS_FreeCString(ctx, key);
        }
        JS_FreePropertyEnum(ctx, ptab, plen);
    } else {
        return JS_ThrowTypeError(ctx, "Invalid bind parameters type: expected object or array");
    }

    return JS_UNDEFINED;
}

/* Ends a run with the result of its last step. A statement is always left reset: it holds no locks, and its next run
 * does not see the error of this one. */
static int tjs__stmt_end(sqlite3_stmt *stmt, int r) {
    /* After a failed step this is the same error again. */
    int reset_r = sqlite3_reset(stmt);

    return r == SQLITE_DONE ? reset_r : r;
}

/* Resets a statement that may not have finished. After an INSERT with RETURNING, this commits. */
static void tjs__stmt_abort(JSContext *ctx, sqlite3_stmt *stmt) {
    sqlite3 *db = sqlite3_db_handle(stmt);

    if (tjs__begin_c_call(ctx, db)) {
        sqlite3_reset(stmt);
        tjs__end_c_call(ctx);
    } else if (stmt) {
        /* SQLite waits for a lock before it calls the commit hook, and the thread that is waiting in terminate() may
         * hold that lock. */
        sqlite3_busy_timeout(db, 0);
        sqlite3_reset(stmt);
    }
}

/* Runs a statement until its next row or its end. Returns false, with an exception that JS can't catch, if this worker
 * is being terminated. */
static bool tjs__stmt_step(JSContext *ctx, sqlite3_stmt *stmt, int *r) {
    bool ok = tjs__begin_c_call(ctx, sqlite3_db_handle(stmt));

    if (ok) {
        *r = sqlite3_step(stmt);
        if (*r != SQLITE_ROW) {
            *r = tjs__stmt_end(stmt, *r);
        }
        ok = tjs__end_c_call(ctx);
    }

    if (!ok) {
        tjs__stmt_abort(ctx, stmt);
    }

    return ok;
}

static JSValue tjs_sqlite3_stmt_all(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Stmt *h = tjs_sqlite3_stmt_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    if (!h->stmt) {
        return JS_ThrowPlainError(ctx, "Statement has been finalized");
    }

    if (argc == 2) {
        JSValue params = argv[1];

        if (JS_IsException(tjs__sqlite3_bind_params(ctx, h, params))) {
            return JS_EXCEPTION;
        }
    }

    JSValue result = JS_NewArray(ctx);
    uint32_t i = 0;
    int r;

    for (;;) {
        if (!tjs__stmt_step(ctx, h->stmt, &r)) {
            JS_FreeValue(ctx, result);
            return JS_EXCEPTION;
        }
        if (r != SQLITE_ROW) {
            break;
        }

        /* An error here can run JS, in Error.prepareStackTrace(), which may also have closed the database. */
        JSValue row = tjs__stmt2obj(ctx, h);
        if (JS_IsException(row) || JS_DefinePropertyValueUint32(ctx, result, i, row, JS_PROP_C_W_E) < 0) {
            JS_FreeValue(ctx, result);
            tjs__stmt_abort(ctx, h->stmt);
            return JS_EXCEPTION;
        }
        i++;
    }

    if (r != SQLITE_OK) {
        JS_FreeValue(ctx, result);
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    return result;
}

static JSValue tjs_sqlite3_stmt_run(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSSqlite3Stmt *h = tjs_sqlite3_stmt_get(ctx, argv[0]);

    if (!h) {
        return JS_EXCEPTION;
    }

    if (!h->stmt) {
        return JS_ThrowPlainError(ctx, "Statement has been finalized");
    }

    if (argc == 2) {
        JSValue params = argv[1];

        if (JS_IsException(tjs__sqlite3_bind_params(ctx, h, params))) {
            return JS_EXCEPTION;
        }
    }

    if (!tjs__begin_c_call(ctx, sqlite3_db_handle(h->stmt))) {
        return JS_EXCEPTION;
    }

    int r;

    while ((r = sqlite3_step(h->stmt)) == SQLITE_ROW) {
    }

    r = tjs__stmt_end(h->stmt, r);

    if (!tjs__end_c_call(ctx)) {
        return JS_EXCEPTION;
    }

    if (r != SQLITE_OK) {
        return tjs_throw_sqlite3_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static const JSCFunctionListEntry tjs_sqlite3_funcs[] = {
    TJS_CFUNC_DEF("open", 2, tjs_sqlite3_open),
    TJS_CFUNC_DEF("load_extension", 3, tjs_sqlite3_load_extension),
    TJS_CFUNC_DEF("close", 1, tjs_sqlite3_close),
    TJS_CFUNC_DEF("exec", 2, tjs_sqlite3_exec),
    TJS_CFUNC_DEF("prepare", 3, tjs_sqlite3_prepare),
    TJS_CFUNC_DEF("in_transaction", 1, tjs_sqlite3_in_transaction),
    TJS_CFUNC_DEF("stmt_finalize", 1, tjs_sqlite3_stmt_finalize),
    TJS_CFUNC_DEF("stmt_expand", 1, tjs_sqlite3_stmt_expand),
    TJS_CFUNC_DEF("stmt_set_read_big_ints", 2, tjs_sqlite3_stmt_set_read_big_ints),
    TJS_CFUNC_DEF("stmt_all", 2, tjs_sqlite3_stmt_all),
    TJS_CFUNC_DEF("stmt_run", 2, tjs_sqlite3_stmt_run),
    TJS_CONST(SQLITE_OPEN_CREATE),
    TJS_CONST(SQLITE_OPEN_READONLY),
    TJS_CONST(SQLITE_OPEN_READWRITE),
};

void tjs__mod_sqlite3_init(JSContext *ctx, JSValue ns) {
    /* Handle object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_SQLITE3, &tjs_sqlite3_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_SQLITE3), JS_NULL);

    /* Statement object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_SQLITE3_STMT, &tjs_sqlite3_stmt_class), 0);
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_SQLITE3_STMT), JS_NULL);

    JSValue obj = JS_NewObjectProto(ctx, JS_NULL);
    JS_SetPropertyFunctionList(ctx, obj, tjs_sqlite3_funcs, countof(tjs_sqlite3_funcs));

    JS_DefinePropertyValueStr(ctx, ns, "sqlite3", obj, JS_PROP_C_W_E);
}
