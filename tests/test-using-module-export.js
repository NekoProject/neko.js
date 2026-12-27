import assert from 'neko:assert';

import def, { early, read, renamed, resource } from './helpers/using-module-export.js';

assert.eq(resource.port, 5);
assert.eq(renamed, resource);
assert.eq(read(), 5);
assert.eq(def(), 5);
assert.eq(early, 'ReferenceError', 'read by a cyclic import, before the module ran');
