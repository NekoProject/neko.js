import assert from 'neko:assert';

// The variable that failed to initialize stays unusable, the ones before it are disposed of.
globalThis.log = [];

const error = await import('./helpers/using-module-init-throws.js').then(() => null, e => e);

assert.eq(error?.message, 'no resource');
assert.eq(globalThis.log.join(), 'dispose a: ReferenceError');
