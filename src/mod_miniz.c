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

#include "private.h"

#include <miniz.h>
#include <string.h>

enum {
    FORMAT_DEFLATE_RAW = 0,
    FORMAT_DEFLATE,
    FORMAT_GZIP,
};

/* clang-format off */
static const uint8_t gzip_header[10] = {
    0x1f, 0x8b,                      /* ID1, ID2 */
    0x08,                            /* CM = deflate */
    0x00,                            /* FLG = no flags */
    0x00, 0x00, 0x00, 0x00,          /* MTIME = 0 */
    0x00,                            /* XFL */
    0xff,                            /* OS = unknown */
};
/* clang-format on */

static int parse_format(JSContext *ctx, JSValue val) {
    const char *str = JS_ToCString(ctx, val);
    if (!str) {
        return -1;
    }

    int format;
    if (!strcmp(str, "deflate-raw")) {
        format = FORMAT_DEFLATE_RAW;
    } else if (!strcmp(str, "deflate")) {
        format = FORMAT_DEFLATE;
    } else if (!strcmp(str, "gzip")) {
        format = FORMAT_GZIP;
    } else {
        JS_ThrowTypeError(ctx, "Invalid compression format: '%s'", str);
        JS_FreeCString(ctx, str);
        return -1;
    }

    JS_FreeCString(ctx, str);
    return format;
}

/*
 * Parse a gzip header (RFC 1952) and return the offset past it.
 * Returns 0 if more data is needed, -1 on error.
 */
static int parse_gzip_header(const uint8_t *data, size_t len, size_t *header_size) {
    static const uint8_t magic[] = { 0x1f, 0x8b, 0x08 /* deflate */ };

    /* Checked first: data that is no gzip can be shorter than a header, and
     * must not be taken for the start of one. */
    for (size_t i = 0; i < len && i < sizeof(magic); i++) {
        if (data[i] != magic[i]) {
            return -1;
        }
    }

    if (len < 10) {
        return 0;
    }

    uint8_t flg = data[3];
    size_t pos = 10;

    /* FEXTRA */
    if (flg & 0x04) {
        if (len < pos + 2) {
            return 0;
        }
        uint16_t xlen = (uint16_t) data[pos] | ((uint16_t) data[pos + 1] << 8);
        pos += 2 + xlen;
        if (len < pos) {
            return 0;
        }
    }

    /* FNAME */
    if (flg & 0x08) {
        while (pos < len && data[pos] != 0) {
            pos++;
        }
        if (pos >= len) {
            return 0;
        }
        pos++;
    }

    /* FCOMMENT */
    if (flg & 0x10) {
        while (pos < len && data[pos] != 0) {
            pos++;
        }
        if (pos >= len) {
            return 0;
        }
        pos++;
    }

    /* FHCRC */
    if (flg & 0x02) {
        if (len < pos + 2) {
            return 0;
        }
        pos += 2;
    }

    *header_size = pos;
    return 1;
}

typedef struct {
    JSContext *ctx;
    mz_stream stream;
    int format;
    bool initialized;
    bool header_written;
    mz_ulong crc32;
    mz_ulong total_in;
} TJSCompressor;

static void tjs_compressor_finalizer(JSRuntime *rt, JSValue val) {
    TJSCompressor *c = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_COMPRESSOR));
    if (c) {
        if (c->initialized) {
            mz_deflateEnd(&c->stream);
        }
        js_free_rt(rt, c);
    }
}

static JSClassDef tjs_compressor_class = {
    "Compressor",
    .finalizer = tjs_compressor_finalizer,
};

static JSValue tjs_compressor_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected format argument");
    }

    int format = parse_format(ctx, argv[0]);
    if (format < 0) {
        return JS_EXCEPTION;
    }

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_COMPRESSOR));
    if (JS_IsException(obj)) {
        return obj;
    }

    TJSCompressor *c = js_mallocz(ctx, sizeof(*c));
    if (!c) {
        JS_FreeValue(ctx, obj);
        return JS_EXCEPTION;
    }

    c->ctx = ctx;
    c->format = format;
    c->crc32 = MZ_CRC32_INIT;
    c->total_in = 0;

    int window_bits;
    switch (format) {
        case FORMAT_DEFLATE_RAW:
        case FORMAT_GZIP:
            window_bits = -MZ_DEFAULT_WINDOW_BITS;
            break;
        case FORMAT_DEFLATE:
        default:
            window_bits = MZ_DEFAULT_WINDOW_BITS;
            break;
    }

    int ret = mz_deflateInit2(&c->stream, MZ_DEFAULT_COMPRESSION, MZ_DEFLATED, window_bits, 9, MZ_DEFAULT_STRATEGY);
    if (ret != MZ_OK) {
        js_free(ctx, c);
        JS_FreeValue(ctx, obj);
        return JS_ThrowPlainError(ctx, "failed to initialize compressor");
    }

    c->initialized = true;
    JS_SetOpaque(obj, c);
    return obj;
}

static JSValue tjs_compressor_process(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSCompressor *c = JS_GetOpaque2(ctx, this_val, tjs__class_id(ctx, TJS_CLASS_COMPRESSOR));
    if (!c) {
        return JS_EXCEPTION;
    }
    if (!c->initialized) {
        return JS_ThrowPlainError(ctx, "compressor is not initialized");
    }

    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected data argument");
    }

    size_t in_size;
    uint8_t *in_data = JS_GetUint8Array(ctx, &in_size, argv[0]);
    if (!in_data) {
        return JS_EXCEPTION;
    }

    int flush = MZ_NO_FLUSH;
    if (argc > 1) {
        int32_t f;
        if (JS_ToInt32(ctx, &f, argv[1])) {
            return JS_EXCEPTION;
        }
        flush = f;
    }

    /* Track CRC32 and total input for gzip. */
    if (c->format == FORMAT_GZIP && in_size > 0) {
        c->crc32 = mz_crc32(c->crc32, in_data, in_size);
        c->total_in += in_size;
    }

    TBuf out;
    tbuf_init(ctx, &out);

    /* Write gzip header on first call. */
    if (c->format == FORMAT_GZIP && !c->header_written) {
        tbuf_put(&out, gzip_header, sizeof(gzip_header));
        c->header_written = true;
    }

    c->stream.next_in = in_data;
    c->stream.avail_in = (mz_uint32) in_size;

    uint8_t tmp[8192];
    do {
        c->stream.next_out = tmp;
        c->stream.avail_out = sizeof(tmp);
        int ret = mz_deflate(&c->stream, flush);
        if (ret != MZ_OK && ret != MZ_STREAM_END && ret != MZ_BUF_ERROR) {
            tbuf_free(&out);
            return JS_ThrowPlainError(ctx, "compression error: %d", ret);
        }
        size_t produced = sizeof(tmp) - c->stream.avail_out;
        if (produced > 0) {
            tbuf_put(&out, tmp, produced);
        }
        if (ret == MZ_STREAM_END) {
            break;
        }
    } while (c->stream.avail_out == 0);

    /* Write gzip trailer on finish. */
    if (c->format == FORMAT_GZIP && flush == MZ_FINISH) {
        uint8_t trailer[8];
        /* CRC32 (little-endian). */
        trailer[0] = (uint8_t) (c->crc32 & 0xff);
        trailer[1] = (uint8_t) ((c->crc32 >> 8) & 0xff);
        trailer[2] = (uint8_t) ((c->crc32 >> 16) & 0xff);
        trailer[3] = (uint8_t) ((c->crc32 >> 24) & 0xff);
        /* ISIZE (little-endian, mod 2^32). */
        uint32_t isize = (uint32_t) (c->total_in & 0xffffffff);
        trailer[4] = (uint8_t) (isize & 0xff);
        trailer[5] = (uint8_t) ((isize >> 8) & 0xff);
        trailer[6] = (uint8_t) ((isize >> 16) & 0xff);
        trailer[7] = (uint8_t) ((isize >> 24) & 0xff);
        tbuf_put(&out, trailer, sizeof(trailer));
    }

    if (out.size == 0) {
        tbuf_free(&out);
        return TJS_NewUint8Array(ctx, NULL, 0);
    }

    JSValue result = TJS_NewUint8Array(ctx, out.buf, out.size);
    if (JS_IsException(result)) {
        tbuf_free(&out);
    }
    return result;
}

/* clang-format off */
static const JSCFunctionListEntry tjs_compressor_proto_funcs[] = {
    TJS_CFUNC_DEF("process", 2, tjs_compressor_process),
};
/* clang-format on */

enum {
    GZIP_STATE_HEADER = 0,
    GZIP_STATE_DATA,
    GZIP_STATE_TRAILER,
    GZIP_STATE_NEXT_MEMBER,
};

#define GZIP_TRAILER_SIZE 8

struct TJSDecompressor {
    JSContext *ctx;
    mz_stream stream;
    int format;
    bool members; /* gzip: go on with the members after the first */
    bool initialized;
    bool ended;
    bool extra_input; /* something followed the end */
    int gzip_state;
    TBuf header_buf;
    TBuf trailer_buf;
    mz_ulong crc32;
    mz_ulong total_out;
};

static void tjs_decompressor_finalizer(JSRuntime *rt, JSValue val) {
    TJSDecompressor *d = JS_GetOpaque(val, tjs__class_id_rt(rt, TJS_CLASS_DECOMPRESSOR));
    if (d) {
        tjs__decompressor_destroy(d, rt);
    }
}

static JSClassDef tjs_decompressor_class = {
    "Decompressor",
    .finalizer = tjs_decompressor_finalizer,
};

static JSValue tjs_decompressor_constructor(JSContext *ctx, JSValue new_target, int argc, JSValue *argv) {
    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected format argument");
    }

    const char *str = JS_ToCString(ctx, argv[0]);
    if (!str) {
        return JS_EXCEPTION;
    }

    TJSDecompressor *d = tjs__decompressor_create(ctx, str, false);
    if (!d) {
        JS_ThrowTypeError(ctx, "Invalid compression format: '%s'", str);
        JS_FreeCString(ctx, str);
        return JS_EXCEPTION;
    }
    JS_FreeCString(ctx, str);

    JSValue obj = JS_NewObjectClass(ctx, tjs__class_id(ctx, TJS_CLASS_DECOMPRESSOR));
    if (JS_IsException(obj)) {
        tjs__decompressor_destroy(d, JS_GetRuntime(ctx));
        return obj;
    }

    JS_SetOpaque(obj, d);
    return obj;
}

/* Returns 1 at the end of the deflate data, with in and in_size moved on to what follows
 * it, 0 if there is more to come, -1 on error. */
static int tjs_decompressor_inflate(TJSDecompressor *d, const uint8_t **in, size_t *in_size, TBuf *out) {
    d->stream.next_in = *in;
    d->stream.avail_in = (mz_uint32) *in_size;

    uint8_t tmp[8192];
    int ret;
    do {
        d->stream.next_out = tmp;
        d->stream.avail_out = sizeof(tmp);
        ret = mz_inflate(&d->stream, MZ_SYNC_FLUSH);
        if (ret != MZ_OK && ret != MZ_STREAM_END && ret != MZ_BUF_ERROR) {
            return -1;
        }
        size_t produced = sizeof(tmp) - d->stream.avail_out;
        if (produced > 0) {
            if (d->format == FORMAT_GZIP) {
                d->crc32 = mz_crc32(d->crc32, tmp, produced);
                d->total_out += produced;
            }
            tbuf_put(out, tmp, produced);
        }
        if (ret == MZ_STREAM_END) {
            *in = d->stream.next_in;
            *in_size = d->stream.avail_in;
            return 1;
        }
        /* Having read all input is not enough to stop: the last matches, and the end of the
         * data, can be left in miniz when its window is full. */
    } while (ret != MZ_BUF_ERROR);

    return 0;
}

static uint32_t read_le32(const uint8_t *p) {
    return (uint32_t) p[0] | ((uint32_t) p[1] << 8) | ((uint32_t) p[2] << 16) | ((uint32_t) p[3] << 24);
}

/* Returns 1 with in and in_size moved past the header, 0 if it needs more, -1 on error. */
static int tjs_decompressor_gzip_header(TJSDecompressor *d, const uint8_t **in, size_t *in_size) {
    TBuf *buf = &d->header_buf;
    size_t before = buf->size;
    const uint8_t *data = *in;
    size_t len = *in_size;

    if (before > 0) {
        tbuf_put(buf, *in, *in_size);
        data = buf->buf;
        len = buf->size;
    }

    size_t header_size;
    int ret = parse_gzip_header(data, len, &header_size);

    /* After a member zlib, and so Node, needs two bytes to see that no other follows: a
     * single one, such as a line break, is no error. */
    if (ret < 0 && !(d->initialized && len < 2)) {
        return -1;
    }

    if (ret <= 0) {
        if (before == 0) {
            tbuf_put(buf, *in, *in_size);
        }
        return 0;
    }

    buf->size = 0;
    *in += header_size - before;
    *in_size -= header_size - before;

    return 1;
}

/* Returns the same as tjs_decompressor_inflate, for the end of the gzip data. */
static int tjs_decompressor_gzip(TJSDecompressor *d, const uint8_t **in, size_t *in_size, TBuf *out) {
    while (*in_size > 0) {
        switch (d->gzip_state) {
            case GZIP_STATE_HEADER: {
                int ret = tjs_decompressor_gzip_header(d, in, in_size);
                if (ret <= 0) {
                    return ret;
                }

                ret =
                    d->initialized ? mz_inflateReset(&d->stream) : mz_inflateInit2(&d->stream, -MZ_DEFAULT_WINDOW_BITS);
                if (ret != MZ_OK) {
                    return -1;
                }
                d->initialized = true;
                d->crc32 = MZ_CRC32_INIT;
                d->total_out = 0;
                d->gzip_state = GZIP_STATE_DATA;
                break;
            }

            case GZIP_STATE_DATA: {
                int ret = tjs_decompressor_inflate(d, in, in_size, out);
                if (ret <= 0) {
                    return ret;
                }

                d->gzip_state = GZIP_STATE_TRAILER;
                break;
            }

            case GZIP_STATE_TRAILER: {
                TBuf *trailer = &d->trailer_buf;
                size_t n = GZIP_TRAILER_SIZE - trailer->size;
                if (n > *in_size) {
                    n = *in_size;
                }
                tbuf_put(trailer, *in, n);
                *in += n;
                *in_size -= n;

                if (trailer->size < GZIP_TRAILER_SIZE) {
                    return 0;
                }
                if (read_le32(trailer->buf) != (uint32_t) d->crc32 ||
                    read_le32(trailer->buf + 4) != (uint32_t) (d->total_out & 0xffffffff)) {
                    return -1;
                }
                trailer->size = 0;
                if (!d->members) {
                    return 1;
                }
                d->gzip_state = GZIP_STATE_NEXT_MEMBER;
                break;
            }

            case GZIP_STATE_NEXT_MEMBER:
                /* A zero byte is padding, and the end. */
                if (**in == 0) {
                    return 1;
                }
                d->gzip_state = GZIP_STATE_HEADER;
                break;
        }
    }

    return 0;
}

/* members: a gzip file can have several, one after the other (RFC 1952). An HTTP body
 * that does is all of them, but the Compression Standard wants one only. */
TJSDecompressor *tjs__decompressor_create(JSContext *ctx, const char *format, bool members) {
    int fmt;
    if (!strcmp(format, "deflate-raw")) {
        fmt = FORMAT_DEFLATE_RAW;
    } else if (!strcmp(format, "deflate")) {
        fmt = FORMAT_DEFLATE;
    } else if (!strcmp(format, "gzip")) {
        fmt = FORMAT_GZIP;
    } else {
        return NULL;
    }

    TJSDecompressor *d = js_mallocz(ctx, sizeof(*d));
    if (!d) {
        return NULL;
    }

    d->ctx = ctx;
    d->format = fmt;
    d->members = members;
    d->crc32 = MZ_CRC32_INIT;
    d->total_out = 0;

    if (fmt == FORMAT_GZIP) {
        d->gzip_state = GZIP_STATE_HEADER;
        tbuf_init(ctx, &d->header_buf);
        tbuf_init(ctx, &d->trailer_buf);
    } else {
        int window_bits;
        switch (fmt) {
            case FORMAT_DEFLATE_RAW:
                window_bits = -MZ_DEFAULT_WINDOW_BITS;
                break;
            case FORMAT_DEFLATE:
            default:
                window_bits = MZ_DEFAULT_WINDOW_BITS;
                break;
        }

        int ret = mz_inflateInit2(&d->stream, window_bits);
        if (ret != MZ_OK) {
            js_free(ctx, d);
            return NULL;
        }
        d->initialized = true;
    }

    return d;
}

/* Input after the end is no error here: the body of an HTTP response may have some. */
int tjs__decompressor_decompress(TJSDecompressor *d, const uint8_t *in, size_t in_len, TBuf *out) {
    if (!d->ended) {
        int ret = d->format == FORMAT_GZIP ? tjs_decompressor_gzip(d, &in, &in_len, out)
                                           : tjs_decompressor_inflate(d, &in, &in_len, out);
        if (ret < 0) {
            return -1;
        }
        d->ended = ret > 0;
    }

    if (d->ended && in_len > 0) {
        d->extra_input = true;
    }

    return 0;
}

void tjs__decompressor_destroy(TJSDecompressor *d, JSRuntime *rt) {
    if (d->initialized) {
        mz_inflateEnd(&d->stream);
    }
    tbuf_free(&d->header_buf);
    tbuf_free(&d->trailer_buf);
    js_free_rt(rt, d);
}

static JSValue tjs_decompressor_process(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSDecompressor *d = JS_GetOpaque2(ctx, this_val, tjs__class_id(ctx, TJS_CLASS_DECOMPRESSOR));
    if (!d) {
        return JS_EXCEPTION;
    }

    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected data argument");
    }

    size_t in_size;
    uint8_t *in_data = JS_GetUint8Array(ctx, &in_size, argv[0]);
    if (!in_data) {
        return JS_EXCEPTION;
    }

    TBuf out;
    tbuf_init(ctx, &out);

    if (tjs__decompressor_decompress(d, in_data, in_size, &out) < 0) {
        tbuf_free(&out);
        return JS_ThrowTypeError(ctx, "the compressed data is not valid");
    }

    if (out.size == 0) {
        tbuf_free(&out);
        return TJS_NewUint8Array(ctx, NULL, 0);
    }

    JSValue result = TJS_NewUint8Array(ctx, out.buf, out.size);
    if (JS_IsException(result)) {
        tbuf_free(&out);
    }
    return result;
}

static JSValue tjs_decompressor_finish(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSDecompressor *d = JS_GetOpaque2(ctx, this_val, tjs__class_id(ctx, TJS_CLASS_DECOMPRESSOR));
    if (!d) {
        return JS_EXCEPTION;
    }

    if (!d->ended) {
        return JS_ThrowTypeError(ctx, "the compressed data is incomplete");
    }

    return JS_UNDEFINED;
}

static JSValue tjs_decompressor_has_extra_input(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSDecompressor *d = JS_GetOpaque2(ctx, this_val, tjs__class_id(ctx, TJS_CLASS_DECOMPRESSOR));
    if (!d) {
        return JS_EXCEPTION;
    }

    return JS_NewBool(ctx, d->extra_input);
}

/* clang-format off */
static const JSCFunctionListEntry tjs_decompressor_proto_funcs[] = {
    TJS_CFUNC_DEF("process", 1, tjs_decompressor_process),
    TJS_CFUNC_DEF("finish", 0, tjs_decompressor_finish),
    TJS_CFUNC_DEF("hasExtraInput", 0, tjs_decompressor_has_extra_input),
};
/* clang-format on */

/*
 * Internal ZIP APIs for tpk support.
 *
 * zipCreate(entries) - entries is an array of { name: string, data: Uint8Array }
 *   Returns a Uint8Array containing the ZIP archive.
 *
 * zipExtract(data) - data is a Uint8Array containing a ZIP archive
 *   Returns an array of { name: string, data: Uint8Array }.
 */

static JSValue tjs_zip_create(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected entries array");
    }

    JSValue entries = argv[0];

    if (!JS_IsArray(entries)) {
        return JS_ThrowTypeError(ctx, "expected an array of entries");
    }

    JSValue lengthVal = JS_GetPropertyStr(ctx, entries, "length");
    uint32_t length;

    if (JS_ToUint32(ctx, &length, lengthVal)) {
        JS_FreeValue(ctx, lengthVal);
        return JS_EXCEPTION;
    }

    JS_FreeValue(ctx, lengthVal);

    mz_zip_archive zip;
    memset(&zip, 0, sizeof(zip));

    if (!mz_zip_writer_init_heap(&zip, 0, 0)) {
        return JS_ThrowPlainError(ctx, "failed to initialize ZIP writer");
    }

    for (uint32_t i = 0; i < length; i++) {
        JSValue entry = JS_GetPropertyUint32(ctx, entries, i);

        if (JS_IsException(entry)) {
            mz_zip_writer_end(&zip);
            return JS_EXCEPTION;
        }

        JSValue nameVal = JS_GetPropertyStr(ctx, entry, "name");
        const char *name = JS_ToCString(ctx, nameVal);

        JS_FreeValue(ctx, nameVal);

        if (!name) {
            JS_FreeValue(ctx, entry);
            mz_zip_writer_end(&zip);
            return JS_EXCEPTION;
        }

        JSValue dataVal = JS_GetPropertyStr(ctx, entry, "data");
        size_t data_size;
        uint8_t *data = JS_GetUint8Array(ctx, &data_size, dataVal);
        if (!data) {
            JS_FreeCString(ctx, name);
            JS_FreeValue(ctx, dataVal);
            JS_FreeValue(ctx, entry);
            mz_zip_writer_end(&zip);
            return JS_EXCEPTION;
        }

        mz_bool ok = mz_zip_writer_add_mem(&zip, name, data, data_size, MZ_DEFAULT_COMPRESSION);

        JS_FreeCString(ctx, name);
        JS_FreeValue(ctx, dataVal);
        JS_FreeValue(ctx, entry);

        if (!ok) {
            mz_zip_writer_end(&zip);
            return JS_ThrowPlainError(ctx, "failed to add entry to ZIP");
        }
    }

    void *buf = NULL;
    size_t buf_size = 0;

    if (!mz_zip_writer_finalize_heap_archive(&zip, &buf, &buf_size)) {
        mz_zip_writer_end(&zip);
        return JS_ThrowPlainError(ctx, "failed to finalize ZIP archive");
    }

    mz_zip_writer_end(&zip);

    JSValue result = JS_NewUint8ArrayCopy(ctx, buf, buf_size);

    free(buf);

    return result;
}

static JSValue tjs_zip_extract(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    if (argc < 1) {
        return JS_ThrowTypeError(ctx, "expected ZIP data");
    }

    size_t zip_size;
    uint8_t *zip_data = JS_GetUint8Array(ctx, &zip_size, argv[0]);
    if (!zip_data) {
        return JS_EXCEPTION;
    }

    mz_zip_archive zip;
    memset(&zip, 0, sizeof(zip));

    if (!mz_zip_reader_init_mem(&zip, zip_data, zip_size, 0)) {
        return JS_ThrowPlainError(ctx, "failed to read ZIP archive");
    }

    mz_uint num_files = mz_zip_reader_get_num_files(&zip);
    JSValue result = JS_NewArray(ctx);

    if (JS_IsException(result)) {
        mz_zip_reader_end(&zip);
        return JS_EXCEPTION;
    }

    uint32_t entry_idx = 0;

    for (mz_uint i = 0; i < num_files; i++) {
        mz_zip_archive_file_stat file_stat;

        if (!mz_zip_reader_file_stat(&zip, i, &file_stat)) {
            JS_FreeValue(ctx, result);
            mz_zip_reader_end(&zip);
            return JS_ThrowPlainError(ctx, "failed to stat ZIP entry");
        }

        /* Skip directories. */
        if (mz_zip_reader_is_file_a_directory(&zip, i)) {
            continue;
        }

        size_t file_size;
        void *file_data = mz_zip_reader_extract_to_heap(&zip, i, &file_size, 0);

        if (!file_data) {
            JS_FreeValue(ctx, result);
            mz_zip_reader_end(&zip);
            return JS_ThrowPlainError(ctx, "failed to extract ZIP entry");
        }

        JSValue entry = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, entry, "name", JS_NewString(ctx, file_stat.m_filename));
        JS_SetPropertyStr(ctx, entry, "data", JS_NewUint8ArrayCopy(ctx, file_data, file_size));
        free(file_data);

        JS_SetPropertyUint32(ctx, result, entry_idx++, entry);
    }

    mz_zip_reader_end(&zip);

    return result;
}

void tjs__mod_miniz_init(JSContext *ctx, JSValue ns) {
    JSValue proto, obj;

    /* Compressor class. */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_COMPRESSOR, &tjs_compressor_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_compressor_proto_funcs, countof(tjs_compressor_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_COMPRESSOR), proto);

    obj = JS_NewCFunction2(ctx, tjs_compressor_constructor, "Compressor", 1, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "Compressor", obj, JS_PROP_C_W_E);

    /* Decompressor class. */
    CHECK_EQ(tjs__class_register(ctx, TJS_CLASS_DECOMPRESSOR, &tjs_decompressor_class), 0);
    proto = JS_NewObject(ctx);
    JS_SetPropertyFunctionList(ctx, proto, tjs_decompressor_proto_funcs, countof(tjs_decompressor_proto_funcs));
    JS_SetClassProto(ctx, tjs__class_id(ctx, TJS_CLASS_DECOMPRESSOR), proto);

    obj = JS_NewCFunction2(ctx, tjs_decompressor_constructor, "Decompressor", 1, JS_CFUNC_constructor, 0);
    JS_DefinePropertyValueStr(ctx, ns, "Decompressor", obj, JS_PROP_C_W_E);

    /* Internal ZIP functions for tpk support. */
    JS_SetPropertyStr(ctx, ns, "zipCreate", JS_NewCFunction(ctx, tjs_zip_create, "zipCreate", 1));
    JS_SetPropertyStr(ctx, ns, "zipExtract", JS_NewCFunction(ctx, tjs_zip_extract, "zipExtract", 1));
}
