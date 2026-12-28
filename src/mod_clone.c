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

#include "private.h"
#include "tjs.h"

/* Structured clone of the objects that are written in JS, such as a Blob, for
 * structuredClone() and mod_channel.c. QuickJS calls the functions that
 * polyfills/cloneable.js sets here for every object marked with markCloneable(). */

static JSValue clone_write(JSContext *ctx, JSValueConst obj) {
    return JS_Call(ctx, TJS_GetRuntime(ctx)->builtins.clone_write_func, JS_UNDEFINED, 1, (JSValue *) &obj);
}

static JSValue clone_read(JSContext *ctx, JSValueConst data) {
    return JS_Call(ctx, TJS_GetRuntime(ctx)->builtins.clone_read_func, JS_UNDEFINED, 1, (JSValue *) &data);
}

/* core.setCloneFuncs(write, read) */
static JSValue tjs_set_clone_funcs(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    TJSRuntime *qrt = TJS_GetRuntime(ctx);

    CHECK(JS_IsUndefined(qrt->builtins.clone_write_func));
    qrt->builtins.clone_write_func = JS_DupValue(ctx, argv[0]);
    qrt->builtins.clone_read_func = JS_DupValue(ctx, argv[1]);
    JS_SetHostObjectFuncs(JS_GetRuntime(ctx), clone_write, clone_read);

    return JS_UNDEFINED;
}

/* core.markCloneable(object) */
static JSValue tjs_mark_cloneable(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    JS_SetHostObject(argv[0]);

    return JS_UNDEFINED;
}

/* core.structuredClone(value) */
static JSValue tjs_structured_clone(JSContext *ctx, JSValue this_val, int argc, JSValue *argv) {
    size_t len;
    uint8_t *buf = JS_WriteObject(ctx,
                                  &len,
                                  argv[0],
                                  JS_WRITE_OBJ_BYTECODE | JS_WRITE_OBJ_REFERENCE | JS_WRITE_OBJ_SAB |
                                      JS_WRITE_OBJ_STRIP_SOURCE | JS_WRITE_OBJ_HOST);
    if (!buf) {
        return JS_EXCEPTION;
    }
    JSValue ret =
        JS_ReadObject(ctx, buf, len, JS_READ_OBJ_BYTECODE | JS_READ_OBJ_REFERENCE | JS_READ_OBJ_SAB | JS_READ_OBJ_HOST);
    js_free(ctx, buf);
    return ret;
}

static const JSCFunctionListEntry tjs_clone_funcs[] = {
    TJS_CFUNC_DEF("setCloneFuncs", 2, tjs_set_clone_funcs),
    TJS_CFUNC_DEF("markCloneable", 1, tjs_mark_cloneable),
    TJS_CFUNC_DEF("structuredClone", 1, tjs_structured_clone),
};

void tjs__mod_clone_init(JSContext *ctx, JSValue ns) {
    JS_SetPropertyFunctionList(ctx, ns, tjs_clone_funcs, countof(tjs_clone_funcs));
}
