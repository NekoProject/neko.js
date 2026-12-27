// An absolute path can have forward slashes on Windows too. It is the same
// module as with backslashes, and its relative imports resolve against it.

import assert from 'neko:assert';
import path from 'neko:path';

const file = path.join(import.meta.dirname, 'helpers', 'import-map-prefix', '..', 'file-url-run.js');
const native = await import(path.normalize(file));
const slashes = await import(path.normalize(file).replaceAll('\\', '/'));

assert.ok(native === slashes, 'both paths load the same module instance');
