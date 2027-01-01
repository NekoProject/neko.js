// Compiled modules with the same name have an import.meta each.

import assert from 'neko:assert';

const { compile, serialize, deserialize, evalBytecode } = neko.engine;
const code = new TextEncoder().encode('globalThis.metas.push(import.meta, (() => import.meta)());');
const first = compile(code, 'same-name.js');
const second = compile(code, 'same-name.js');
const third = deserialize(serialize(first));

globalThis.metas = [];

// The first one comes last, because its import.meta is only filled when it runs.
for (const module of [ third, second, first ]) {
    await evalBytecode(module);
}

const { metas } = globalThis;

assert.eq(metas.length, 6);

for (const meta of metas) {
    assert.eq(meta.url, 'same-name.js');
}

for (let i = 0; i < metas.length; i += 2) {
    assert.ok(metas[i] === metas[i + 1], 'a function has the import.meta of its module');
}

assert.eq(new Set(metas).size, 3, 'each module has its own');
