import assert from 'neko:assert';

// Optional arguments do not count.
for (const name of [ 'Module', 'Instance', 'Memory', 'Table', 'Global' ]) {
    assert.is(WebAssembly[name].length, 1, `WebAssembly.${name}.length`);
}
