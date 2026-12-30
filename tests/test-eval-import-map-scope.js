// The scopes of an import map apply to code of eval() as to the module that calls it.

import assert from 'neko:assert';

import { evalHere } from './helpers/eval-here.js';

neko.setImportMap({
    imports: { pkg: './import-map-lib.js' },
    scopes: { './': { pkg: './own-url.js' } },
}, `${import.meta.dirname}/helpers`);

const code = 'import("pkg").then(m => Object.keys(m).join())';

assert.eq(await eval(code), 'value', 'outside of the scope');
assert.eq(await evalHere(code), 'default', 'in the scope');
