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
#include "tbuf.h"
#include "utils.h"

#include <string.h>
#include <uv.h>

#ifndef _WIN32
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

typedef struct TJSFsReq TJSFsReq;

typedef struct {
    JSContext *ctx;
    uv_file fd;
    /* False for stdin, stdout and stderr, which all runtimes of the process share:
     * a Worker that ends must leave them open. */
    bool owns_fd;
    JSValue path;
    /* close() waits for the operations in flight: one that ran after it could hit
     * another file, opened since, that got the same descriptor. */
    int pending;
    TJSFsReq *close_req;
} TJSFile;

static void tjs_file_finalizer(JSRuntime *rt, JSValue val) {
    TJSFile *f = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_FILE));
    if (f) {
        if (f->owns_fd && f->fd != -1) {
            uv_fs_t req;
            uv_fs_close(NULL, &req, f->fd, NULL);
            uv_fs_req_cleanup(&req);
        }
        JS_FreeValueRT(rt, f->path);
        js_free_rt(rt, f);
    }
}

static JSClassDef tjs_file_class = {
    "File",
    .finalizer = tjs_file_finalizer,
};

typedef struct {
    JSContext *ctx;
    uv_dir_t *dir;
    JSValue path;
    bool done;
    bool reading;
    /* A close() that waits for the readdir in flight. */
    TJSFsReq *close_req;
} TJSDir;

static void tjs_dir_finalizer(JSRuntime *rt, JSValue val) {
    TJSDir *d = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_DIR));
    if (d) {
        if (d->dir) {
            uv_fs_t req;
            uv_fs_closedir(NULL, &req, d->dir, NULL);
            uv_fs_req_cleanup(&req);
        }
        JS_FreeValueRT(rt, d->path);
        js_free_rt(rt, d);
    }
}

static JSClassDef tjs_dir_class = { "Directory", .finalizer = tjs_dir_finalizer };

typedef struct {
    JSValue name;
    uv_dirent_type_t type;
} TJSDirEnt;

static void tjs_dirent_finalizer(JSRuntime *rt, JSValue val) {
    TJSDirEnt *de = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_DIRENT));
    if (de) {
        JS_FreeValueRT(rt, de->name);
        js_free_rt(rt, de);
    }
}

static JSClassDef tjs_dirent_class = { "DirEnt", .finalizer = tjs_dirent_finalizer };

typedef struct {
    uint64_t st_mode;
} TJSStatResult;

static void tjs_stat_finalizer(JSRuntime *rt, JSValue val) {
    TJSStatResult *sr = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_STAT));
    if (sr) {
        js_free_rt(rt, sr);
    }
}

static JSClassDef tjs_stat_class = { "StatResult", .finalizer = tjs_stat_finalizer };

struct TJSFsReq {
    uv_fs_t req;
    JSContext *ctx;
    JSValue obj;
    /* The file this request is counted as pending on. */
    TJSFile *file;
    TJSPromise result;
    TJSBufferRef buf_ref;
    /* Per-request storage so concurrent readdir requests don't share a slot. */
    uv_dirent_t dirent;
};

typedef struct {
    uv_work_t req;
    TBuf dbuf;
    JSContext *ctx;
    int r;
    char *filename;
    TJSPromise result;
} TJSReadFileReq;

static JSValue tjs_new_file(JSContext *ctx, uv_file fd, const char *path, bool owns_fd) {
    TJSFile *f;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_FILE));
    if (JS_IsException(obj)) {
        return obj;
    }

    f = js_malloc(ctx, sizeof(*f));
    if (!f) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    f->path = JS_NewString(ctx, path);
    f->ctx = ctx;
    f->fd = fd;
    f->owns_fd = owns_fd;
    f->pending = 0;
    f->close_req = NULL;

    JS_SetOpaque(obj, f);
    return obj;
}

static TJSFile *tjs_file_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_FILE));
}

static JSValue tjs_new_dir(JSContext *ctx, uv_dir_t *dir, const char *path) {
    TJSDir *d;
    JSValue obj;

    obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_DIR));
    if (JS_IsException(obj)) {
        return obj;
    }

    d = js_malloc(ctx, sizeof(*d));
    if (!d) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    d->path = JS_NewString(ctx, path);
    d->ctx = ctx;
    d->dir = dir;
    d->done = false;
    d->reading = false;
    d->close_req = NULL;

    JS_SetOpaque(obj, d);
    return obj;
}

static TJSDir *tjs_dir_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_DIR));
}

static JSValue tjs_new_dirent(JSContext *ctx, uv_dirent_t *dent) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_DIRENT));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSDirEnt *de = js_malloc(ctx, sizeof(*de));
    if (!de) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    de->name = JS_NewString(ctx, dent->name);
    de->type = dent->type;

    JS_SetOpaque(obj, de);
    return obj;
}

static TJSDirEnt *tjs_dirent_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_DIRENT));
}

static JSValue tjs_new_dir_result(JSContext *ctx, bool done) {
    JSValue obj = JS_NewObjectProto(ctx, JS_NULL);
    if (JS_IsException(obj)) {
        return obj;
    }

    JS_DefinePropertyValueStr(ctx, obj, "done", JS_NewBool(ctx, done), JS_PROP_C_W_E);
    return obj;
}

static JSValue tjs_new_stat(JSContext *ctx, uv_stat_t *st) {
    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_STAT));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSStatResult *sr = js_malloc(ctx, sizeof(*sr));
    if (!sr) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    sr->st_mode = st->st_mode;

#define SET_UINT64_FIELD(x)                                                                                            \
    JS_DefinePropertyValueStr(ctx, obj, STRINGIFY(x), JS_NewInt64(ctx, st->st_##x), JS_PROP_C_W_E);

    SET_UINT64_FIELD(dev);
    SET_UINT64_FIELD(mode);
    SET_UINT64_FIELD(nlink);
    SET_UINT64_FIELD(uid);
    SET_UINT64_FIELD(gid);
    SET_UINT64_FIELD(rdev);
    SET_UINT64_FIELD(ino);
    SET_UINT64_FIELD(size);
    SET_UINT64_FIELD(blksize);
    SET_UINT64_FIELD(blocks);
    SET_UINT64_FIELD(flags);
#undef SET_UINT64_FIELD

#define SET_TIMESPEC_FIELD(x)                                                                                          \
    JS_DefinePropertyValueStr(ctx,                                                                                     \
                              obj,                                                                                     \
                              STRINGIFY(x),                                                                            \
                              JS_NewDate(ctx, st->st_##x.tv_sec * 1e3 + st->st_##x.tv_nsec / 1e6),                     \
                              JS_PROP_C_W_E);
    SET_TIMESPEC_FIELD(atim);
    SET_TIMESPEC_FIELD(mtim);
    SET_TIMESPEC_FIELD(ctim);
    SET_TIMESPEC_FIELD(birthtim);
#undef SET_TIMESPEC_FIELD

    JS_SetOpaque(obj, sr);
    return obj;
}

static TJSStatResult *tjs_stat_get(JSContext *ctx, JSValue obj) {
    return JS_GetOpaque2(ctx, obj, tjs__class_id(ctx, TJS_CLASS_STAT));
}

static JSValue tjs_new_statfs(JSContext *ctx, uv_statfs_t *st) {
    JSValue obj = JS_NewObjectProto(ctx, JS_NULL);
    if (JS_IsException(obj)) {
        return obj;
    }

#define DEF_FIELD(x) JS_DefinePropertyValueStr(ctx, obj, STRINGIFY(x), JS_NewInt64(ctx, st->f_##x), JS_PROP_C_W_E);
    DEF_FIELD(type);
    DEF_FIELD(bsize);
    DEF_FIELD(blocks);
    DEF_FIELD(bfree);
    DEF_FIELD(bavail);
    DEF_FIELD(files);
    DEF_FIELD(ffree);
#undef DEF_FIELD

    return obj;
}

/* For a path that can't be used. As in Node.js, the promise is rejected: the path can come from
 * a client, and an exception would end a program that only handles rejections. */
static JSValue tjs_reject_exception(JSContext *ctx) {
    JSValue error = JS_GetException(ctx);
    TJSPromise result;
    JSValue promise = TJS_InitPromise(ctx, &result);
    if (JS_IsException(promise)) {
        JS_FreeValue(ctx, error);
        return promise;
    }

    TJS_SettlePromise(ctx, &result, true, error);

    return promise;
}

static JSValue tjs_fsreq_init(JSContext *ctx, TJSFsReq *fr, JSValue obj) {
    fr->ctx = ctx;
    fr->req.data = fr;
    fr->obj = JS_DupValue(ctx, obj);
    fr->file = NULL;
    tjs_buf_ref_init(&fr->buf_ref);

    return TJS_InitPromise(ctx, &fr->result);
}

static JSValue tjs_file_req_init(JSContext *ctx, TJSFsReq *fr, JSValue obj, TJSFile *f) {
    JSValue p = tjs_fsreq_init(ctx, fr, obj);
    fr->file = f;
    f->pending++;
    return p;
}

static void uv__fs_req_cb(uv_fs_t *req);

/* The descriptor is forgotten right away, and stays so if closing it fails: from
 * here on it can belong to another file. */
static void tjs_file_submit_close(TJSFile *f) {
    TJSFsReq *fr = f->close_req;
    int r = uv_fs_close(tjs_get_loop(fr->ctx), &fr->req, f->fd, uv__fs_req_cb);
    CHECK_EQ(r, 0);
    f->fd = -1;
    f->close_req = NULL;
}

static void tjs_dir_submit_close(TJSDir *d) {
    TJSFsReq *fr = d->close_req;
    int r = uv_fs_closedir(tjs_get_loop(fr->ctx), &fr->req, d->dir, uv__fs_req_cb);
    CHECK_EQ(r, 0);
    d->dir = NULL;
    d->close_req = NULL;
}

static void uv__fs_req_cb(uv_fs_t *req) {
    TJSFsReq *fr = req->data;
    if (!fr) {
        return;
    }

    JSContext *ctx = fr->ctx;
    JSValue arg;
    TJSFile *f;
    TJSDir *d;
    bool is_reject = false;

    if (req->result < 0) {
        arg = tjs_new_error(ctx, fr->req.result);
        is_reject = true;
        goto skip;
    }

    switch (req->fs_type) {
        case UV_FS_OPEN:
            arg = tjs_new_file(ctx, fr->req.result, fr->req.path, true);
            break;
        case UV_FS_CLOSE:
            arg = JS_UNDEFINED;
            f = tjs_file_get(ctx, fr->obj);
            CHECK_NOT_NULL(f);
            JS_FreeValue(ctx, f->path);
            f->path = JS_UNDEFINED;
            break;
        case UV_FS_READ:
            arg = fr->req.result == 0 ? JS_NULL : JS_NewInt32(ctx, fr->req.result);
            break;
        case UV_FS_WRITE:
            arg = JS_NewInt32(ctx, fr->req.result);
            break;

        case UV_FS_STAT:
        case UV_FS_LSTAT:
        case UV_FS_FSTAT:
            arg = tjs_new_stat(ctx, &fr->req.statbuf);
            break;

        case UV_FS_STATFS:
            arg = tjs_new_statfs(ctx, fr->req.ptr);
            break;

        case UV_FS_READLINK:
        case UV_FS_REALPATH:
            arg = JS_NewString(ctx, fr->req.ptr);
            break;

        case UV_FS_COPYFILE:
        case UV_FS_FDATASYNC:
        case UV_FS_FSYNC:
        case UV_FS_FTRUNCATE:
        case UV_FS_MKDIR:
        case UV_FS_RENAME:
        case UV_FS_RMDIR:
        case UV_FS_UNLINK:
        case UV_FS_CHOWN:
        case UV_FS_LCHOWN:
        case UV_FS_FCHOWN:
        case UV_FS_CHMOD:
        case UV_FS_FCHMOD:
        case UV_FS_UTIME:
        case UV_FS_LUTIME:
        case UV_FS_FUTIME:
        case UV_FS_LINK:
        case UV_FS_SYMLINK:
            arg = JS_UNDEFINED;
            break;

        case UV_FS_MKDTEMP:
            arg = JS_NewString(ctx, fr->req.path);
            break;

        case UV_FS_MKSTEMP:
            arg = tjs_new_file(ctx, fr->req.result, fr->req.path, true);
            break;

        case UV_FS_OPENDIR:
            arg = tjs_new_dir(ctx, fr->req.ptr, fr->req.path);
            break;

        case UV_FS_CLOSEDIR:
            arg = JS_UNDEFINED;
            d = tjs_dir_get(ctx, fr->obj);
            CHECK_NOT_NULL(d);
            JS_FreeValue(ctx, d->path);
            d->path = JS_UNDEFINED;
            break;

        case UV_FS_READDIR:
            d = tjs_dir_get(ctx, fr->obj);
            d->done = fr->req.result == 0;
            arg = tjs_new_dir_result(ctx, d->done);
            if (fr->req.result != 0) {
                JSValue item = tjs_new_dirent(ctx, &fr->dirent);
                JS_DefinePropertyValueStr(ctx, arg, "value", item, JS_PROP_C_W_E);
            }
            break;

        default:
            abort();
    }

skip:
    TJS_SettlePromise(ctx, &fr->result, is_reject, arg);

    tjs_buf_ref_release(ctx, &fr->buf_ref);

    /* Still uses the directory of a readdir, so it has to come before closing that. */
    uv_fs_req_cleanup(&fr->req);

    f = fr->file;
    if (f) {
        f->pending--;
        if (f->pending == 0 && f->close_req) {
            tjs_file_submit_close(f);
        }
    }

    if (req->fs_type == UV_FS_READDIR) {
        d = tjs_dir_get(ctx, fr->obj);
        CHECK_NOT_NULL(d);
        d->reading = false;
        if (d->close_req) {
            tjs_dir_submit_close(d);
        }
    }

    JS_FreeValue(ctx, fr->obj);
    js_free(ctx, fr);

    tjs__execute_jobs(ctx);
}

/* File functions */

static JSValue tjs_file_rw(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    /* arg 0: buffer */
    TJSBufferRef buf_ref;
    if (tjs_buf_ref_get(ctx, argv[0], &buf_ref)) {
        return JS_EXCEPTION;
    }

    /* arg 1: position (on the file) */
    int64_t pos = -1;
    if (!JS_IsUndefined(argv[1]) && JS_ToInt64(ctx, &pos, argv[1])) {
        tjs_buf_ref_release(ctx, &buf_ref);
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        tjs_buf_ref_release(ctx, &buf_ref);
        return JS_EXCEPTION;
    }

    uv_buf_t b = uv_buf_init((char *) buf_ref.data, buf_ref.size);

    int r;
    if (magic) {
        r = uv_fs_write(tjs_get_loop(ctx), &fr->req, f->fd, &b, 1, pos, uv__fs_req_cb);
    } else {
        r = uv_fs_read(tjs_get_loop(ctx), &fr->req, f->fd, &b, 1, pos, uv__fs_req_cb);
    }
    if (r != 0) {
        tjs_buf_ref_release(ctx, &buf_ref);
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    tjs_file_req_init(ctx, fr, this_val, f);
    fr->buf_ref = buf_ref;
    return fr->result.p;
}

static JSValue tjs_file_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    if (f->close_req) {
        return JS_DupValue(ctx, f->close_req->result.p);
    }

    if (f->fd == -1) {
        return JS_NewSettledPromise(ctx, false, JS_UNDEFINED);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    JSValue p = tjs_fsreq_init(ctx, fr, this_val);
    f->close_req = fr;
    if (f->pending == 0) {
        tjs_file_submit_close(f);
    }

    return p;
}

static JSValue tjs_file_stat(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_fstat(tjs_get_loop(ctx), &fr->req, f->fd, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_truncate(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    int64_t offset = 0;
    if (!JS_IsUndefined(argv[0]) && JS_ToInt64(ctx, &offset, argv[0])) {
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_ftruncate(tjs_get_loop(ctx), &fr->req, f->fd, offset, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_sync(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_fsync(tjs_get_loop(ctx), &fr->req, f->fd, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_datasync(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_fdatasync(tjs_get_loop(ctx), &fr->req, f->fd, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_chmod(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    int mode;
    if (JS_IsUndefined(argv[0]) || JS_ToInt32(ctx, &mode, argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a number for mode parameter");
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_fchmod(tjs_get_loop(ctx), &fr->req, f->fd, mode, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_chown(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    int uid;
    if (JS_IsUndefined(argv[0]) || JS_ToInt32(ctx, &uid, argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a number for uid parameter");
    }

    int gid;
    if (JS_IsUndefined(argv[1]) || JS_ToInt32(ctx, &gid, argv[1])) {
        return JS_ThrowTypeError(ctx, "expected a number for gid parameter");
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    int r = uv_fs_fchown(tjs_get_loop(ctx), &fr->req, f->fd, uid, gid, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_utime(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    double atime;
    if (JS_ToFloat64(ctx, &atime, argv[0])) {
        return JS_EXCEPTION;
    }

    double mtime;
    if (JS_ToFloat64(ctx, &mtime, argv[1])) {
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    /* Date.getTime is in ms, convert to seconds. */
    int r = uv_fs_futime(tjs_get_loop(ctx), &fr->req, f->fd, atime / 1000, mtime / 1000, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_file_req_init(ctx, fr, this_val, f);
}

static JSValue tjs_file_fileno(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }

    return JS_NewInt32(ctx, f->fd);
}

static JSValue tjs_file_path_get(JSContext *ctx, JSValue this_val) {
    TJSFile *f = tjs_file_get(ctx, this_val);
    if (!f) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, f->path);
}

/* Dir functions */

static JSValue tjs_dir_close(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSDir *d = tjs_dir_get(ctx, this_val);
    if (!d) {
        return JS_EXCEPTION;
    }

    if (d->close_req) {
        return JS_DupValue(ctx, d->close_req->result.p);
    }

    if (!d->dir) {
        return JS_NewSettledPromise(ctx, false, JS_UNDEFINED);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    JSValue p = tjs_fsreq_init(ctx, fr, this_val);
    d->close_req = fr;
    if (!d->reading) {
        tjs_dir_submit_close(d);
    }

    return p;
}

static JSValue tjs_dir_path_get(JSContext *ctx, JSValue this_val) {
    TJSDir *d = tjs_dir_get(ctx, this_val);
    if (!d) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, d->path);
}

static JSValue tjs_dir_next(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSDir *d = tjs_dir_get(ctx, this_val);
    if (!d) {
        return JS_EXCEPTION;
    }

    if (!d->dir) {
        return JS_ThrowTypeError(ctx, "directory is closed");
    }

    if (d->done) {
        JSValue result = tjs_new_dir_result(ctx, true);
        if (JS_IsException(result)) {
            return result;
        }
        JSValue p = JS_NewSettledPromise(ctx, false, result);
        JS_FreeValue(ctx, result);
        return p;
    }

    if (d->reading) {
        return JS_ThrowTypeError(ctx, "directory iteration already in progress");
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        return JS_EXCEPTION;
    }

    memset(&fr->dirent, 0, sizeof(fr->dirent));
    d->dir->dirents = &fr->dirent;
    d->dir->nentries = 1;

    int r = uv_fs_readdir(tjs_get_loop(ctx), &fr->req, d->dir, uv__fs_req_cb);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    d->reading = true;

    return tjs_fsreq_init(ctx, fr, this_val);
}

static JSValue tjs_dir_iterator(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    return JS_DupValue(ctx, this_val);
}

/* DirEnt functions */

static JSValue tjs_dirent_name_get(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }
    return JS_DupValue(ctx, de->name);
}

static JSValue tjs_dirent_isblockdevice(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_BLOCK);
}

static JSValue tjs_dirent_ischaracterdevice(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_CHAR);
}

static JSValue tjs_dirent_isdirectory(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_DIR);
}

static JSValue tjs_dirent_isfifo(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_FIFO);
}

static JSValue tjs_dirent_isfile(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_FILE);
}

static JSValue tjs_dirent_issocket(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_SOCKET);
}

static JSValue tjs_dirent_issymlink(JSContext *ctx, JSValue this_val) {
    TJSDirEnt *de = tjs_dirent_get(ctx, this_val);
    if (!de) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, de->type == UV_DIRENT_LINK);
}

/* StatResult functions */

static JSValue tjs_stat_isblockdevice(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

#ifdef S_IFBLK
    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFBLK);
#else
    return JS_FALSE;
#endif
}

static JSValue tjs_stat_ischaracterdevice(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFCHR);
}

static JSValue tjs_stat_isdirectory(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFDIR);
}

static JSValue tjs_stat_isfifo(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFIFO);
}

static JSValue tjs_stat_isfile(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFREG);
}

static JSValue tjs_stat_issocket(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

#if defined(S_IFSOCK)
    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFSOCK);
#else
    return JS_FALSE;
#endif
}

static JSValue tjs_stat_issymlink(JSContext *ctx, JSValue this_val) {
    TJSStatResult *sr = tjs_stat_get(ctx, this_val);
    if (!sr) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, (sr->st_mode & S_IFMT) == S_IFLNK);
}

/* Module functions */

static int js__uv_open_flags(const char *strflags, size_t len) {
    int flags = 0, read = 0, write = 0;

    for (int i = 0; i < len; i++) {
        switch (strflags[i]) {
            case 'r':
                read = 1;
                break;
            case 'w':
                write = 1;
                flags |= O_TRUNC | O_CREAT;
                break;
            case 'a':
                write = 1;
                flags |= O_APPEND | O_CREAT;
                break;
            case '+':
                read = 1;
                write = 1;
                break;
            case 'x':
                flags |= O_EXCL;
                break;
            default:
                break;
        }
    }

    flags |= read ? (write ? O_RDWR : O_RDONLY) : (write ? O_WRONLY : 0);

    return flags;
}

static JSValue tjs_fs_open(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path;
    const char *strflags;
    size_t len;
    int flags;
    int32_t mode;

    path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    strflags = JS_ToCStringLen(ctx, &len, argv[1]);
    if (!strflags) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }
    flags = js__uv_open_flags(strflags, len);
    JS_FreeCString(ctx, strflags);

    /* POSIX leaves O_EXCL without O_CREAT undefined. */
    if ((flags & O_EXCL) && !(flags & O_CREAT)) {
        JS_FreeCString(ctx, path);
        return JS_ThrowTypeError(ctx, "flag 'x' must be combined with 'w' or 'a'");
    }

    mode = 0666;
    if (!JS_IsUndefined(argv[2]) && JS_ToInt32(ctx, &mode, argv[2])) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_open(tjs_get_loop(ctx), &fr->req, path, flags, mode, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_file_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    uv_file fd;

    if (JS_ToInt32(ctx, &fd, argv[0])) {
        return JS_EXCEPTION;
    }

    const char *path = "";
    if (argc > 1 && JS_IsString(argv[1])) {
        path = tjs_to_cstring_without_nul(ctx, argv[1], "path");
        if (!path) {
            return JS_EXCEPTION;
        }
    }

    JSValue obj = tjs_new_file(ctx, fd, path, false);

    if (argc > 1 && JS_IsString(argv[1])) {
        JS_FreeCString(ctx, path);
    }

    return obj;
}

static JSValue tjs_fs_stat(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r;
    if (magic) {
        r = uv_fs_lstat(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    } else {
        r = uv_fs_stat(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    }
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_stat_sync(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return JS_EXCEPTION;
    }

    uv_fs_t req;
    int r = uv_fs_stat(NULL, &req, path, NULL);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        uv_fs_req_cleanup(&req);
        return tjs_throw_errno(ctx, r);
    }

    JSValue ret = tjs_new_stat(ctx, &req.statbuf);
    uv_fs_req_cleanup(&req);

    return ret;
}

static JSValue tjs_fs_realpath(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_realpath(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_unlink(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_unlink(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_rename(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    const char *new_path = tjs_to_cstring_without_nul(ctx, argv[1], "newPath");
    if (!new_path) {
        JS_FreeCString(ctx, path);
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        JS_FreeCString(ctx, new_path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_rename(tjs_get_loop(ctx), &fr->req, path, new_path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    JS_FreeCString(ctx, new_path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_mkdtemp(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *tpl = tjs_to_cstring_without_nul(ctx, argv[0], "template");
    if (!tpl) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, tpl);
        return JS_EXCEPTION;
    }

    int r = uv_fs_mkdtemp(tjs_get_loop(ctx), &fr->req, tpl, uv__fs_req_cb);
    JS_FreeCString(ctx, tpl);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_mkstemp(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *tpl = tjs_to_cstring_without_nul(ctx, argv[0], "template");
    if (!tpl) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, tpl);
        return JS_EXCEPTION;
    }

    int r = uv_fs_mkstemp(tjs_get_loop(ctx), &fr->req, tpl, uv__fs_req_cb);
    JS_FreeCString(ctx, tpl);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_rmdir(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_rmdir(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_mkdir(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    int32_t mode = 0777;
    if (argc >= 2 && !JS_IsUndefined(argv[1])) {
        if (JS_ToInt32(ctx, &mode, argv[1])) {
            JS_FreeCString(ctx, path);
            return JS_EXCEPTION;
        }
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_mkdir(tjs_get_loop(ctx), &fr->req, path, mode, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static int tjs__mkdir_sync(const char *path, int mode) {
    uv_fs_t req;
    int r = uv_fs_mkdir(NULL, &req, path, mode, NULL);
    uv_fs_req_cleanup(&req);
    return r;
}

static JSValue tjs_fs_mkdir_sync(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return JS_EXCEPTION;
    }

    int32_t mode = 0777;
    if (argc >= 2 && !JS_IsUndefined(argv[1])) {
        if (JS_ToInt32(ctx, &mode, argv[1])) {
            JS_FreeCString(ctx, path);
            return JS_EXCEPTION;
        }
    }

    int r = tjs__mkdir_sync(path, mode);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        return tjs_throw_errno(ctx, r);
    }

    return JS_UNDEFINED;
}

static JSValue tjs_fs_copyfile(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    const char *new_path = tjs_to_cstring_without_nul(ctx, argv[1], "newPath");
    if (!new_path) {
        JS_FreeCString(ctx, path);
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        JS_FreeCString(ctx, new_path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_copyfile(tjs_get_loop(ctx), &fr->req, path, new_path, 0, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    JS_FreeCString(ctx, new_path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_readdir(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_opendir(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static void tjs__readfile_work_cb(uv_work_t *req) {
    TJSReadFileReq *fr = req->data;
    CHECK_NOT_NULL(fr);

    fr->r = tjs__load_file(fr->ctx, &fr->dbuf, fr->filename);
}

static void tjs__readfile_after_work_cb(uv_work_t *req, int status) {
    TJSReadFileReq *fr = req->data;
    CHECK_NOT_NULL(fr);

    JSContext *ctx = fr->ctx;
    JSValue arg;
    bool is_reject = false;

    if (status != 0) {
        arg = tjs_new_error(ctx, status);
        is_reject = true;
    } else if (fr->r < 0) {
        arg = tjs_new_error(ctx, fr->r);
        is_reject = true;
    } else {
        /* The buffer was allocated with raw (untracked) realloc on the worker
           thread to avoid a data race on QJS malloc_state. We must copy it
           into a QJS-tracked allocation here because ArrayBuffer.prototype.transfer
           calls js_realloc on the backing buffer, which would corrupt malloc_state
           if the buffer was never tracked. */
        size_t size = fr->dbuf.size;
        if (size == 0) {
            arg = TJS_NewUint8Array(ctx, NULL, 0);
            if (JS_IsException(arg)) {
                is_reject = true;
            }
        } else {
            uint8_t *buf = js_malloc(ctx, size);
            if (buf) {
                memcpy(buf, fr->dbuf.buf, size);
                arg = TJS_NewUint8Array(ctx, buf, size);
                if (JS_IsException(arg)) {
                    js_free(ctx, buf);
                    is_reject = true;
                }
            } else {
                arg = JS_EXCEPTION;
                is_reject = true;
            }
        }
    }

    TJS_SettlePromise(ctx, &fr->result, is_reject, arg);

    tbuf_free(&fr->dbuf);
    js_free(ctx, fr->filename);
    js_free(ctx, fr);

    tjs__execute_jobs(ctx);
}

static JSValue tjs_fs_readfile(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSReadFileReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    fr->ctx = ctx;
    tbuf_init(NULL, &fr->dbuf);
    fr->r = -1;
    fr->filename = js_strdup(ctx, path);
    fr->req.data = fr;
    JS_FreeCString(ctx, path);

    int r = uv_queue_work(tjs_get_loop(ctx), &fr->req, tjs__readfile_work_cb, tjs__readfile_after_work_cb);
    if (r != 0) {
        js_free(ctx, fr->filename);
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return TJS_InitPromise(ctx, &fr->result);
}

#ifndef _WIN32
/* An open directory whose entries are being removed. */
typedef struct {
    DIR *dir;
    /* In the directory above. Points into its names, except for the first one. */
    const char *name;
    /* For each entry its d_type, then its name with the null byte. All are read before the first
     * is removed: some systems skip others when a directory changes while it is being read. */
    TBuf names;
    size_t pos;
    bool listed;
} TJSRemoveLevel;

typedef struct {
    uv_work_t req;
    JSContext *ctx;
    TJSPromise result;
    char *path;
    TJSRemoveLevel *levels;
    size_t depth;
    size_t capacity;
    bool started;
    int r;
} TJSRemoveReq;

/* How long one remove() keeps a thread of the pool before other work gets its turn. */
#define TJS__REMOVE_SLICE_NS (1000 * 1000)

/* What is gone already needs no removing. */
static int tjs__remove_errno(void) {
    return errno == ENOENT ? 0 : uv_translate_sys_error(errno);
}

static int tjs__remove_parent_fd(TJSRemoveReq *rr) {
    return rr->depth == 0 ? AT_FDCWD : dirfd(rr->levels[rr->depth - 1].dir);
}

static int tjs__remove_unlink(int fd, const char *name, int flags) {
    int r;

    do {
        r = unlinkat(fd, name, flags);
    } while (r != 0 && errno == EINTR);

    return r == 0 ? 0 : tjs__remove_errno();
}

static int tjs__remove_open(TJSRemoveReq *rr, int parent_fd, const char *name) {
    if (rr->depth == rr->capacity) {
        size_t capacity = rr->capacity ? rr->capacity * 2 : 16;
        TJSRemoveLevel *levels = tjs__realloc(rr->levels, capacity * sizeof(*levels));
        if (!levels) {
            return UV_ENOMEM;
        }
        rr->levels = levels;
        rr->capacity = capacity;
    }

    int fd;
    do {
        fd = openat(parent_fd, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    } while (fd == -1 && errno == EINTR);
    if (fd == -1) {
        return tjs__remove_errno();
    }

    DIR *dir = fdopendir(fd);
    if (!dir) {
        int r = uv_translate_sys_error(errno);
        close(fd);
        return r;
    }

    TJSRemoveLevel *level = &rr->levels[rr->depth++];
    *level = (TJSRemoveLevel){ .dir = dir, .name = name };
    tbuf_init(NULL, &level->names);
    return 0;
}

static void tjs__remove_close(TJSRemoveReq *rr) {
    TJSRemoveLevel *level = &rr->levels[--rr->depth];
    closedir(level->dir);
    tbuf_free(&level->names);
}

static int tjs__remove_entry(TJSRemoveReq *rr, const char *name, bool is_dir) {
    int parent_fd = tjs__remove_parent_fd(rr);
    int r = tjs__remove_unlink(parent_fd, name, is_dir ? AT_REMOVEDIR : 0);

    /* sshfs answers EPERM for a directory that is not empty. */
    if (is_dir && (r == UV_ENOTEMPTY || r == UV_EEXIST || r == UV_EPERM)) {
        return tjs__remove_open(rr, parent_fd, name);
    }

    return r;
}

static int tjs__remove_start(TJSRemoveReq *rr) {
    struct stat st;
    size_t len = strlen(rr->path);
    bool must_be_dir = len > 1 && rr->path[len - 1] == '/';

    /* A link whose target is missing: as in Node.js, there is nothing to remove. */
    if (must_be_dir && lstat(rr->path, &st) != 0 && errno == ENOENT) {
        return 0;
    }

    /* With a slash at the end, the system follows a symbolic link, even with O_NOFOLLOW. */
    while (len > 1 && rr->path[len - 1] == '/') {
        rr->path[--len] = '\0';
    }

    if (lstat(rr->path, &st) != 0) {
        return tjs__remove_errno();
    }

    if (must_be_dir && !S_ISDIR(st.st_mode)) {
        return UV_ENOTDIR;
    }

    return tjs__remove_entry(rr, rr->path, S_ISDIR(st.st_mode));
}

/* Reads one name, removes one entry, or leaves a directory that is done. */
static int tjs__remove_next(TJSRemoveReq *rr) {
    TJSRemoveLevel *level = &rr->levels[rr->depth - 1];

    if (!level->listed) {
        errno = 0;
        struct dirent *ent = readdir(level->dir);

        if (!ent) {
            level->listed = true;
            return tjs__remove_errno();
        }

        if (strcmp(ent->d_name, ".") == 0 || strcmp(ent->d_name, "..") == 0) {
            return 0;
        }

        tbuf_putc(&level->names, ent->d_type);
        tbuf_put(&level->names, ent->d_name, strlen(ent->d_name) + 1);
        return tbuf_error(&level->names) ? UV_ENOMEM : 0;
    }

    if (level->pos == level->names.size) {
        const char *name = level->name;
        tjs__remove_close(rr);
        return tjs__remove_unlink(tjs__remove_parent_fd(rr), name, AT_REMOVEDIR);
    }

    uint8_t type = level->names.buf[level->pos];
    const char *name = (const char *) level->names.buf + level->pos + 1;
    level->pos += strlen(name) + 2;

    if (type == DT_UNKNOWN) {
        struct stat st;
        if (fstatat(dirfd(level->dir), name, &st, AT_SYMLINK_NOFOLLOW) != 0) {
            return tjs__remove_errno();
        }
        type = S_ISDIR(st.st_mode) ? DT_DIR : DT_REG;
    }

    return tjs__remove_entry(rr, name, type == DT_DIR);
}

static bool tjs__remove_is_done(TJSRemoveReq *rr) {
    return rr->r != 0 || rr->depth == 0;
}

static void tjs__remove_work_cb(uv_work_t *req) {
    TJSRemoveReq *rr = req->data;
    uint64_t end = uv_hrtime() + TJS__REMOVE_SLICE_NS;

    if (!rr->started) {
        rr->started = true;
        rr->r = tjs__remove_start(rr);
    }

    while (!tjs__remove_is_done(rr)) {
        rr->r = tjs__remove_next(rr);

        if (uv_hrtime() > end) {
            break;
        }
    }
}

static void tjs__remove_after_work_cb(uv_work_t *req, int status) {
    TJSRemoveReq *rr = req->data;
    JSContext *ctx = rr->ctx;
    CHECK_EQ(status, 0);

    if (!tjs__remove_is_done(rr) && tjs__can_run_js(TJS_GetRuntime(ctx))) {
        CHECK_EQ(uv_queue_work(tjs_get_loop(ctx), &rr->req, tjs__remove_work_cb, tjs__remove_after_work_cb), 0);
        return;
    }

    while (rr->depth > 0) {
        tjs__remove_close(rr);
    }
    tjs__free(rr->levels);

    TJS_SettlePromise(ctx, &rr->result, rr->r != 0, rr->r != 0 ? tjs_new_error(ctx, rr->r) : JS_UNDEFINED);

    js_free(ctx, rr->path);
    js_free(ctx, rr);

    tjs__execute_jobs(ctx);
}

static JSValue tjs_fs_remove_tree(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSRemoveReq *rr = js_mallocz(ctx, sizeof(*rr));
    if (!rr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    rr->ctx = ctx;
    rr->req.data = rr;
    rr->path = js_strdup(ctx, path);
    JS_FreeCString(ctx, path);
    if (!rr->path) {
        js_free(ctx, rr);
        return JS_EXCEPTION;
    }

    CHECK_EQ(uv_queue_work(tjs_get_loop(ctx), &rr->req, tjs__remove_work_cb, tjs__remove_after_work_cb), 0);

    return TJS_InitPromise(ctx, &rr->result);
}
#endif

static JSValue tjs_fs_xchown(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    int uid;
    if (JS_IsUndefined(argv[1]) || JS_ToInt32(ctx, &uid, argv[1])) {
        return JS_ThrowTypeError(ctx, "expected a number for uid parameter");
    }

    int gid;
    if (JS_IsUndefined(argv[2]) || JS_ToInt32(ctx, &gid, argv[2])) {
        return JS_ThrowTypeError(ctx, "expected a number for gid parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = (magic == 1 ? uv_fs_lchown : uv_fs_chown)(tjs_get_loop(ctx), &fr->req, path, uid, gid, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_chmod(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    int mode;
    if (JS_IsUndefined(argv[1]) || JS_ToInt32(ctx, &mode, argv[1])) {
        return JS_ThrowTypeError(ctx, "expected a number for mode parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_chmod(tjs_get_loop(ctx), &fr->req, path, mode, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_xutime(JSContext *ctx, JSValue this_val, int argc, JSValue *argv, int magic) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    double atime;
    if (JS_ToFloat64(ctx, &atime, argv[1])) {
        return JS_EXCEPTION;
    }

    double mtime;
    if (JS_ToFloat64(ctx, &mtime, argv[2])) {
        return JS_EXCEPTION;
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    /* Date.getTime is in ms, convert to seconds. */
    int r = (magic == 1 ? uv_fs_lutime
                        : uv_fs_utime)(tjs_get_loop(ctx), &fr->req, path, atime / 1000, mtime / 1000, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_readlink(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_readlink(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_link(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }
    if (!JS_IsString(argv[1])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    const char *path2 = tjs_to_cstring_without_nul(ctx, argv[1], "newPath");
    if (!path2) {
        JS_FreeCString(ctx, path);
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        JS_FreeCString(ctx, path2);
        return JS_EXCEPTION;
    }

    int r = uv_fs_link(tjs_get_loop(ctx), &fr->req, path, path2, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    JS_FreeCString(ctx, path2);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_symlink(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }
    if (!JS_IsString(argv[1])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    const char *path2 = tjs_to_cstring_without_nul(ctx, argv[1], "newPath");
    if (!path2) {
        JS_FreeCString(ctx, path);
        return tjs_reject_exception(ctx);
    }

    int flags;
    if (JS_ToInt32(ctx, &flags, argv[2])) {
        JS_FreeCString(ctx, path);
        JS_FreeCString(ctx, path2);
        return JS_EXCEPTION;
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        JS_FreeCString(ctx, path2);
        return JS_EXCEPTION;
    }

    int r = uv_fs_symlink(tjs_get_loop(ctx), &fr->req, path, path2, flags, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    JS_FreeCString(ctx, path2);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static JSValue tjs_fs_statfs(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (!JS_IsString(argv[0])) {
        return JS_ThrowTypeError(ctx, "expected a string for path parameter");
    }

    const char *path = tjs_to_cstring_without_nul(ctx, argv[0], "path");
    if (!path) {
        return tjs_reject_exception(ctx);
    }

    TJSFsReq *fr = js_malloc(ctx, sizeof(*fr));
    if (!fr) {
        JS_FreeCString(ctx, path);
        return JS_EXCEPTION;
    }

    int r = uv_fs_statfs(tjs_get_loop(ctx), &fr->req, path, uv__fs_req_cb);
    JS_FreeCString(ctx, path);
    if (r != 0) {
        js_free(ctx, fr);
        return tjs_throw_errno(ctx, r);
    }

    return tjs_fsreq_init(ctx, fr, JS_UNDEFINED);
}

static const JSCFunctionListEntry tjs_file_proto_funcs[] = {
    TJS_CFUNC_MAGIC_DEF("read", 2, tjs_file_rw, 0),
    TJS_CFUNC_MAGIC_DEF("write", 2, tjs_file_rw, 1),
    TJS_CFUNC_DEF("close", 0, tjs_file_close),
    TJS_CFUNC_DEF("fileno", 0, tjs_file_fileno),
    TJS_CFUNC_DEF("stat", 0, tjs_file_stat),
    TJS_CFUNC_DEF("truncate", 1, tjs_file_truncate),
    TJS_CFUNC_DEF("sync", 0, tjs_file_sync),
    TJS_CFUNC_DEF("datasync", 0, tjs_file_datasync),
    TJS_CFUNC_DEF("chmod", 1, tjs_file_chmod),
    TJS_CFUNC_DEF("chown", 2, tjs_file_chown),
    TJS_CFUNC_DEF("utime", 2, tjs_file_utime),
    TJS_CGETSET_DEF("path", tjs_file_path_get, NULL),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "FileHandle", JS_PROP_C_W_E),
    JS_CFUNC_DEF("[Symbol.asyncDispose]", 0, tjs_file_close),
};

static const JSCFunctionListEntry tjs_dir_proto_funcs[] = {
    TJS_CFUNC_DEF("close", 0, tjs_dir_close),
    JS_CGETSET_DEF("path", tjs_dir_path_get, NULL),
    TJS_CFUNC_DEF("next", 0, tjs_dir_next),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "DirHandle", JS_PROP_C_W_E),
    TJS_CFUNC_DEF("[Symbol.asyncIterator]", 0, tjs_dir_iterator),
    JS_CFUNC_DEF("[Symbol.asyncDispose]", 0, tjs_dir_close),
};

static const JSCFunctionListEntry tjs_dirent_proto_funcs[] = {
    TJS_CGETSET_DEF("isBlockDevice", tjs_dirent_isblockdevice, NULL),
    TJS_CGETSET_DEF("isCharacterDevice", tjs_dirent_ischaracterdevice, NULL),
    TJS_CGETSET_DEF("isDirectory", tjs_dirent_isdirectory, NULL),
    TJS_CGETSET_DEF("isFIFO", tjs_dirent_isfifo, NULL),
    TJS_CGETSET_DEF("isFile", tjs_dirent_isfile, NULL),
    TJS_CGETSET_DEF("isSocket", tjs_dirent_issocket, NULL),
    TJS_CGETSET_DEF("isSymbolicLink", tjs_dirent_issymlink, NULL),
    TJS_CGETSET_DEF("name", tjs_dirent_name_get, NULL),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "DirEnt", JS_PROP_C_W_E),
};

static const JSCFunctionListEntry tjs_stat_proto_funcs[] = {
    TJS_CGETSET_DEF("isBlockDevice", tjs_stat_isblockdevice, NULL),
    TJS_CGETSET_DEF("isCharacterDevice", tjs_stat_ischaracterdevice, NULL),
    TJS_CGETSET_DEF("isDirectory", tjs_stat_isdirectory, NULL),
    TJS_CGETSET_DEF("isFIFO", tjs_stat_isfifo, NULL),
    TJS_CGETSET_DEF("isFile", tjs_stat_isfile, NULL),
    TJS_CGETSET_DEF("isSocket", tjs_stat_issocket, NULL),
    TJS_CGETSET_DEF("isSymbolicLink", tjs_stat_issymlink, NULL),
    JS_PROP_STRING_DEF("[Symbol.toStringTag]", "StatResult", JS_PROP_C_W_E),
};

static const JSCFunctionListEntry tjs_fs_funcs[] = {
    TJS_UVCONST(FS_SYMLINK_DIR),
    TJS_UVCONST(FS_SYMLINK_JUNCTION),
    TJS_CFUNC_DEF("open", 3, tjs_fs_open),
    TJS_CFUNC_MAGIC_DEF("stat", 1, tjs_fs_stat, 0),
    TJS_CFUNC_MAGIC_DEF("lstat", 1, tjs_fs_stat, 1),
    TJS_CFUNC_DEF("realPath", 1, tjs_fs_realpath),
    TJS_CFUNC_DEF("unlink", 1, tjs_fs_unlink),
    TJS_CFUNC_DEF("rename", 2, tjs_fs_rename),
    TJS_CFUNC_DEF("makeTempDir", 1, tjs_fs_mkdtemp),
    TJS_CFUNC_DEF("mkstemp", 1, tjs_fs_mkstemp),
    TJS_CFUNC_DEF("rmdir", 1, tjs_fs_rmdir),
    TJS_CFUNC_DEF("mkdir", 2, tjs_fs_mkdir),
    TJS_CFUNC_DEF("copyFile", 2, tjs_fs_copyfile),
    TJS_CFUNC_DEF("readDir", 1, tjs_fs_readdir),
    TJS_CFUNC_DEF("readFile", 1, tjs_fs_readfile),
    TJS_CFUNC_MAGIC_DEF("chown", 3, tjs_fs_xchown, 0),
    TJS_CFUNC_MAGIC_DEF("lchown", 3, tjs_fs_xchown, 1),
    TJS_CFUNC_DEF("chmod", 2, tjs_fs_chmod),
    TJS_CFUNC_MAGIC_DEF("utime", 3, tjs_fs_xutime, 0),
    TJS_CFUNC_MAGIC_DEF("lutime", 3, tjs_fs_xutime, 1),
    TJS_CFUNC_DEF("readLink", 1, tjs_fs_readlink),
    TJS_CFUNC_DEF("link", 2, tjs_fs_link),
    TJS_CFUNC_DEF("symlink", 3, tjs_fs_symlink),
    TJS_CFUNC_DEF("statFs", 1, tjs_fs_statfs),
    /* Internal */
    TJS_CFUNC_DEF("mkdirSync", 2, tjs_fs_mkdir_sync),
    TJS_CFUNC_DEF("statSync", 1, tjs_fs_stat_sync),
#ifndef _WIN32
    TJS_CFUNC_DEF("removeTree", 1, tjs_fs_remove_tree),
#endif
};

void tjs__mod_fs_init(JSContext *ctx, JSValue ns) {
    JSValue proto;

    /* File object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_FILE, &tjs_file_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_file_proto_funcs, countof(tjs_file_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_FILE), proto);
    JSValue file_ctor = JS_NewCFunction2(ctx, tjs_file_constructor, "File", 2, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "File", file_ctor, JS_PROP_C_W_E);

    /* Dir object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_DIR, &tjs_dir_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_dir_proto_funcs, countof(tjs_dir_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_DIR), proto);

    /* DirEnt object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_DIRENT, &tjs_dirent_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_dirent_proto_funcs, countof(tjs_dirent_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_DIRENT), proto);

    /* StatResult object */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_STAT, &tjs_stat_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_stat_proto_funcs, countof(tjs_stat_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_STAT), proto);

    JS_SetPropertyFunctionList(ctx, ns, tjs_fs_funcs, countof(tjs_fs_funcs));
}
