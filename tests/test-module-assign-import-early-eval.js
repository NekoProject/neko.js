import assert from 'neko:assert';

import { importedErrors, ownErrors } from './helpers/module-assign-import-early-eval.js';

export const early = 1;
export default 2;
export { early as renamed };

// eval() is compiled on its own, and still knows that an import is never writable.
for (const [ code, error ] of Object.entries(importedErrors)) {
    assert.eq(error, 'TypeError', code);
}

assert.eq(Object.keys(importedErrors).length, 21, 'every way to run every assignment');

// A constant of the module itself is different.
for (const [ code, error ] of Object.entries(ownErrors)) {
    assert.eq(error, 'ReferenceError', code);
}

assert.eq(Object.keys(ownErrors).length, 7);
