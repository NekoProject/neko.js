// Code of eval() and new Function() imports from the directory of the module that calls them, also
// if that got the code, `eval` or `Function` from another one, or if another one runs the function.

import assert from 'neko:assert';

import { evalHere, evalIndirectlyHere, functionHere } from './helpers/eval-here.js';
import expected from './helpers/own-url.js';

const inHelpers = 'import("./own-url.js").then(m => m.default)';
const inTests = 'import("./helpers/own-url.js").then(m => m.default)';
const call = eval('fn => fn()');

for (const [ name, load ] of Object.entries({
    'eval() there': () => evalHere(inHelpers),
    'indirect eval() there': () => evalIndirectlyHere(inHelpers),
    'new Function() there': () => functionHere(`return ${inHelpers}`)(),
    'new Function() there, called by code of eval() here': () => call(functionHere(`return ${inHelpers}`)),
    'new Function() here, called by code of eval() there': () => evalHere('f => f()')(new Function(`return ${inTests}`)),
    'eval() here in code of eval() there': () => evalHere('f => f()')(() => eval(inTests)),
    'eval() there in code of eval() here': () => call(() => evalHere(inHelpers)),
})) {
    assert.eq(await load().catch(String), expected, name);
}
