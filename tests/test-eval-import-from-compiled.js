// Code that a module from compile() passes to eval() imports other compiled modules by the
// relative names that they have for that module.

import assert from 'neko:assert';

const compile = (source, name) => neko.engine.compile(new TextEncoder().encode(source), name);
const code = 'import("./compiled-b.js").then(m => m.default)';

compile('export default "compiled";', 'eval-import/compiled-b.js');

const module = compile(`globalThis.loaded = eval(${JSON.stringify(code)});`, 'eval-import/compiled-a.js');

await neko.engine.evalBytecode(module);
assert.eq(await globalThis.loaded, 'compiled');
