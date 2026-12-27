import assert from 'neko:assert';

// Response.error() can be cloned, although its status can't be given to the
// constructor.

const clone = Response.error().clone();

assert.eq(clone.type, 'error', 'type');
assert.eq(clone.status, 0, 'status');
assert.eq(clone.ok, false, 'ok');
assert.eq(clone.body, null, 'body');
