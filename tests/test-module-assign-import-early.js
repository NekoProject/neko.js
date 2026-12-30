import assert from 'neko:assert';

import { errors } from './helpers/module-assign-import-early.js';

export const early = 1;

// A binding that is imported is never writable, whether the other module ran or not.
assert.deepEqual(errors, { read: 'ReferenceError', assign: 'TypeError', assignInFunction: 'TypeError' });
